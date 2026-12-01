import { requestApi } from "./session-api.js";

const $ = selector => document.querySelector(selector);
const modal = $("#modal"), body = $("#modalBody");
const page = document.body.dataset.page;
const params = new URLSearchParams(location.search);
const input = $("#searchInput");
const viewModes = { simple: "Simple", intermediate: "Intermediate", advanced: "Advanced" };
const money = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 2 });
let comparison = [null, null];
let user, toastTimer;

function readComparison(account) {
  try {
    const saved = JSON.parse(sessionStorage.getItem("demo-ui-comparison:" + account.id));
    return [saved?.[0] ?? null, saved?.[1] ?? null];
  } catch { return [null, null]; }
}

function loginUrl() {
  const next = ["brand", "devices", "product", "compare"].includes(page) ? location.pathname + location.search : "";
  return next ? "/login/?" + new URLSearchParams({ next }) : "/login/";
}

function browseUrl(query = "", category = "all", sort = "popular", resultsOnly = false) {
  const destination = new URLSearchParams();
  if (query) destination.set("q", query.trim().slice(0, 120));
  if (category !== "all") destination.set("category", category);
  if (sort !== "popular") destination.set("sort", sort);
  if (resultsOnly) destination.set("browse", "1");
  return "/homepage/devices.html" + (destination.size ? "?" + destination : "");
}

function productUrl(id, deviceCategory, searchContext, suggested = false) {
  const destination = new URLSearchParams({ id });
  if (deviceCategory && deviceCategory !== "all") destination.set("deviceCategory", deviceCategory);
  if (searchContext) {
    for (const [key, value] of searchContext) if (value && key !== "page") destination.set(key, value);
    destination.set("results", "1");
  }
  if (suggested) destination.set("suggested", "1");
  return "/productinfopage/?" + destination;
}

function deviceLink(id, label, className = "control", category) {
  return linkTo(productUrl(id, category), label, className);
}

function stored(key, fallback) {
  try { return JSON.parse(localStorage.getItem(key)) ?? fallback; }
  catch { return fallback; }
}

function store(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); }
  catch { /* Browsing remains available with storage disabled. */ }
}

function setMode(mode) {
  if (!Object.hasOwn(viewModes, mode)) mode = mode === "standard" ? "intermediate" : "simple";
  document.body.dataset.view = mode;
  document.querySelectorAll("[data-view-select]").forEach(control => { control.value = mode; });
  store("demo-ui-view", mode);
  $("#devicePanel .device-detail")?.dispatchEvent(new Event("viewchange"));
}
function listingSummary({ id, name, image, price, rating, category }) {
  return { id, name, image, price, rating, category };
}
let recentlyViewed = [];
let recentHistoryVersion = 0;

function recentSearchKey() {
  return "demo-ui-search-image:" + user.id;
}

async function loadRecentlyViewed() {
  const version = recentHistoryVersion;
  try {
    const products = await api("/history/products");
    if (version === recentHistoryVersion) recentlyViewed = products;
  } catch {
    if (version === recentHistoryVersion) recentlyViewed = [];
  }
  refreshRecent();
}

function refreshRecent() {
  const area = $("#recent");
  if (!area || !user) return;

  const hero = $(".hero-art");
  const latest = stored(recentSearchKey(), null);

  hero.querySelector(".latest-search")?.remove();
  hero.classList.toggle("has-search-image", Boolean(latest));

  if (latest) {
    const feature = deviceLink(
      latest.id, null, "latest-search", latest.category
    );
    feature.append(
      imageFor(latest),
      node("span", "Latest search match"),
      node("strong", latest.name)
    );
    hero.append(feature);
  }
  area.hidden = !recentlyViewed.length && !latest;
  area.replaceChildren();
  if (area.hidden) return;

  const chips = recentlyViewed.map(product => {
    const chip = deviceLink(
      product.id, product.name, "control recent-chip", product.category
    );
    chip.title = product.name;
    return chip;
  });

  area.append(
    node("strong", "Recently viewed"),
    ...chips,
    button("Clear", async event => {
      const control = event.currentTarget;
      control.disabled = true;
      const account = user.id;
      try {
        await api("/history/products", { method: "DELETE" });
        if (user?.id !== account) return;
        recentHistoryVersion++;
        recentlyViewed = [];
        store(recentSearchKey(), null);
        refreshRecent();
      } catch (error) {
        toast(error.message);
      } finally {
        control.disabled = false;
      }
    })
  );
}

  

function node(tag, text, className) {
  const element = document.createElement(tag);
  if (text != null) element.textContent = text;
  if (className) element.className = className;
  return element;
}

function button(label, action, className = "control") {
  const element = node("button", label, className);
  element.type = "button";
  element.addEventListener("click", action);
  return element;
}

function linkTo(url, label, className = "control") {
  const link = node("a", label, className);
  link.href = url;
  return link;
}

async function api(path, options) {
  try { return await requestApi(path, options); }
  catch (error) {
    if (error.status === 401 && !path.startsWith("/auth/")) setUser(null);
    throw error;
  }
}

function toast(text) {
  const message = $("#toast");
  message.textContent = text;
  message.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => message.classList.remove("show"), 3400);
}

function open(title, ...children) {
  $("#modalTitle").textContent = title;
  body.replaceChildren(...children);
  if (!modal.open) modal.showModal();
}

function productImageUrl(product) {
  const url = typeof product.image === "string" ? product.image.trim() : "";
  if (url.startsWith("/images/") || /^https:\/\//i.test(url)) return url;
  if (/^\/\/[^/]/.test(url)) return "https:" + url;
  return "";
}

function imageFor(product) {
  const image = node("img", null, "product-image");
  image.alt = "";
  image.loading = "lazy";
  image.src = productImageUrl(product) || "/images/generic.jpg";
  image.addEventListener("error", () => { image.src = "/images/generic.jpg"; }, { once: true });
  return image;
}

function updateCompare() {
  if (user) {
    try { sessionStorage.setItem("demo-ui-comparison:" + user.id, JSON.stringify(comparison)); }
    catch { /* The shortlist still works for this page. */ }
  }
  const count = $("#compareCount");
  const selected = comparison.filter(Boolean).length;
  if (count) count.textContent = selected ? `(${selected})` : "";
  for (const control of document.querySelectorAll(".compare-product")) {
    const added = comparison.some(product => product?.id === control.dataset.id);
    control.textContent = added ? "Remove from comparison" : "Add to comparison";
    control.setAttribute("aria-pressed", String(added));
  }
}

function compareControl(product) {
  const added = comparison.some(item => item?.id === product.id);
  const control = button(added ? "Remove from comparison" : "Add to comparison", () => {
    const existing = comparison.findIndex(item => item?.id === product.id);
    const slot = existing >= 0 ? existing : comparison.indexOf(null);
    if (slot < 0) return toast("Both spots are filled. Open Compare to replace a laptop.");
    comparison[slot] = existing >= 0 ? null : product;
    updateCompare();
  }, "control compare-product");
  control.dataset.id = product.id;
  control.setAttribute("aria-pressed", String(added));
  return control;
}

function saveProductButton(product, removeSaved) {
  const control = button(removeSaved ? "Remove saved" : "Save", async () => {
    if (!user) return auth();
    control.disabled = true;
    try {
      await api("/saved/" + encodeURIComponent(product.id), { method: removeSaved ? "DELETE" : "PUT" });
      if (removeSaved) {
        removeSaved();
        toast("Device removed.");
      } else {
        control.textContent = "Saved";
        return;
      }
    } catch (error) { toast(error.message); }
    control.disabled = false;
  });
  return control;
}

async function loadSavedProducts() {
  const ids = await api("/saved");
  const results = await Promise.allSettled(ids.map(id => api("/account/products/" + encodeURIComponent(id))));
  return results.map((result, index) => ({
    id: ids[index], product: result.status === "fulfilled" ? result.value : null
  }));
}

function showComparisonPage() {
  const pickers = $("#comparePickers");
  const details = $("#compareDetails");
  const loadVersions = [0, 0];
  const panels = [];
  let savedProducts;

  for (const side of [0, 1]) {
    const title = `Laptop ${side + 1}`;
    const panel = node("section", null, "compare-picker");
    const selection = node("div", "No laptop selected", "compare-selection");
    panels.push(selection);
    const form = node("form", null, "compare-search");
    const field = node("input", null, "control");
    Object.assign(field, { type: "search", placeholder: "Brand or model", maxLength: 120, required: true });
    field.setAttribute("aria-label", `Search for ${title.toLowerCase()}`);
    const submit = node("button", "Search", "control");
    submit.type = "submit";
    form.append(field, submit);
    const choices = node("div", null, "compare-choices");
    choices.setAttribute("aria-live", "polite");
    let choicesVersion = 0;

    function showChoices(products, emptyMessage) {
      if (!products.length) {
        choices.textContent = emptyMessage;
        return;
      }
      choices.replaceChildren(...products.map(product => button(
        product.name + (product.price ? " · " + product.price : ""),
        () => {
          if (comparison[1 - side]?.id === product.id) {
            toast("That laptop is already on the other side.");
            return;
          }
          choices.replaceChildren();
          choose(side, product);
        }, "control compare-choice"
      )));
    }

    form.addEventListener("submit", async event => {
      event.preventDefault();
      const q = field.value.trim();
      if (!q) return;
      const version = ++choicesVersion;
      choices.textContent = "Searching for laptops…";
      try {
        const { products } = await api("/products?" + new URLSearchParams({ category: "laptops", q }));
        if (version === choicesVersion) showChoices(products.filter(isComparisonLaptop), "No matching laptops found.");
      } catch (error) {
        if (version === choicesVersion) choices.textContent = error.message;
      }
    });
    const saved = button("Pick from saved", async () => {
      const version = ++choicesVersion;
      choices.textContent = "Loading saved laptops…";
      try {
        savedProducts ??= loadSavedProducts().finally(() => { savedProducts = undefined; });
        const entries = await savedProducts;
        if (version === choicesVersion) {
          showChoices(entries.map(entry => entry.product).filter(isComparisonLaptop), "No saved laptops are available.");
        }
      } catch (error) {
        if (version === choicesVersion) choices.textContent = error.message;
      }
    });
    panel.append(node("h2", title), selection, form, saved, choices);
    pickers.append(panel);
  }

  function render() {
    for (const [side, product] of comparison.entries()) {
      const selection = panels[side];
      if (!product) {
        selection.textContent = "No laptop selected";
        continue;
      }
      selection.replaceChildren(imageFor(product),
        deviceLink(product.id, product.name, "compare-selection-name", "laptops"),
        node("p", product.price || "Price unavailable"),
        button("Remove laptop", () => {
          loadVersions[side]++;
          comparison[side] = null;
          updateCompare();
          render();
        }));
    }
    details.replaceChildren(laptopComparisonTable(comparison));
  }

  async function choose(side, product) {
    const version = ++loadVersions[side];
    comparison[side] = product;
    updateCompare();
    render();
    try {
      const listing = await api("/products/" + encodeURIComponent(product.id));
      if (version !== loadVersions[side]) return;
      comparison[side] = listing;
      updateCompare();
      render();
    } catch {
      if (version === loadVersions[side]) toast("Only the available listing details are shown.");
    }
  }

  render();
  comparison.forEach((product, side) => { if (product) void choose(side, product); });
}

function isComparisonLaptop(product) {
  return product && product.category !== "phones" && !/^SAMPLE-PHONE/.test(product.id);
}

function laptopComparisonTable(products) {
  const content = node("section", null, "compare-table-section");
  if (!products.every(Boolean)) {
    content.append(node("p", "Pick two laptops to see their prices and specs side by side."));
    return content;
  }

  const table = node("table");
  const heading = table.createTHead().insertRow();
  for (const label of ["What to compare", "Laptop 1", "Laptop 2"]) {
    const cell = node("th", label);
    cell.scope = "col";
    heading.append(cell);
  }
  const rows = table.createTBody();
  function addRow(label, values) {
    const row = rows.insertRow();
    const title = node("th", label);
    title.scope = "row";
    row.append(title);
    for (const { value, explanation } of values) {
      const cell = node("td", value || "Not listed");
      if (value && explanation) cell.append(node("p", explanation, "spec-hint"));
      row.append(cell);
    }
  }

  addRow("Listed price", products.map(product => ({ value: product.price })));
  const specs = products.map(laptopListingSpecs);
  for (const [index, item] of specs[0].entries()) {
    addRow(item.label, specs.map((items, side) => {
      const spec = items[index];
      return { value: spec.value, explanation: item.key === "storage"
        ? spec.explanation + " " + storageExpansion(products[side]) : spec.explanation };
    }));
  }

  const prices = products.map(product => listingPrice(product.price));
  content.append(node("h2", "Side-by-side comparison"));
  if (prices.every(price => price !== undefined)) {
    const difference = prices[1] - prices[0];
    const message = difference === 0 ? "Both laptops have the same listed price."
      : `Laptop ${difference > 0 ? "1" : "2"} costs ${money.format(Math.abs(difference))} less.`;
    content.append(node("p", message, "compare-price-summary"));
  }
  const wrapper = node("div", null, "compare-table-scroll");
  wrapper.append(table);
  content.append(wrapper);
  return content;
}

function productCard(product, saved = false) {
  const card = node("article", null, "card");
  const prices = node("div", null, "price");
  prices.append(node("p", "Price: " + (product.price || "Unavailable")));
  const original = node("p", "Original Price: ");
  original.append(product.original ? node("s", product.original) : "Unavailable");
  prices.append(original);
  const actions = node("div", null, "card-actions");
  actions.append(deviceLink(product.id, "View details", "view", product.category));
  if (isComparisonLaptop(product)) actions.append(compareControl(product));
  actions.append(saveProductButton(product, saved ? () => card.replaceWith(node("p", "Device removed.")) : null));
  const title = node("h3");
  title.append(deviceLink(product.id, product.name, "device-title-link", product.category));
  const photoLink = deviceLink(product.id, "", "device-image-link", product.category);
  photoLink.setAttribute("aria-label", "View " + product.name);
  photoLink.append(imageFor(product));
  const info = node("div", null, "card-info");
info.append(title, prices);

const rating = product.rating
  ? `${product.rating} ★ (${(product.reviews ?? 0).toLocaleString("en-IN")} reviews)`
  : "Unavailable";

info.append(
  node("p", "Rating: " + rating, "rate"),
  node("p", "Minimum Offer Price: " + (product.minimumOfferPrice || "Unavailable"), "offer-price")
);

const highlights = Object.entries(product.specs || {})
  .filter(([label]) => ["Processor", "RAM", "Storage"].includes(label));

if (highlights.length) {
  const summary = node("ul", null, "card-highlights");
  for (const [label, value] of highlights) {
    summary.append(node("li", `${label} · ${value}`));
  }
  info.append(summary);
}

card.append(photoLink, info, actions);
return card;
}

async function showDevice(id, selectedCategory, suggested) {
  const content = node("div", "Loading listing…", "device-detail");
  $("#devicePanel").replaceChildren(content);
  try {
    const product = await api("/products/" + encodeURIComponent(id));
    void api("/history/products", { method: "POST", json: {
      id: product.id, name: product.name, category: product.category || selectedCategory, image: productImageUrl(product)
    } }).catch(() => { /* A failed history write should not prevent the listing from opening. */ });
    document.title = product.name + " | Demo UI";
    const description = node("p", product.description || "The listing does not include a description.", "whitespace-pre-wrap my-3");
    const photo = imageFor(product);
    photo.className = "listing-photo";
    const headline = node("div", null, "device-headline");
    if (suggested) headline.append(node("p", "Top search result", "device-context"));
    headline.append(node("h1", product.name), node("p", product.price || "Price unavailable", "device-price"));
    for (const [label, value] of [["Original price", product.original], ["Minimum offer price", product.minimumOfferPrice],
      ["Brand", product.brand], ["Availability", product.availability]]) {
      if (value) headline.append(node("p", label + ": " + value));
    }
    const overview = node("div", null, "device-overview");
    overview.append(photo, headline);
    content.replaceChildren(overview);
    description.classList.add("listing-description");
    const specPanel = node("section", null, "mt-4");
    const specs = Object.entries(product.specs || {});
    const level = node("select", null, "control");
    level.dataset.viewSelect = "";
    level.setAttribute("aria-label", "Device view mode");
    for (const [value, label] of Object.entries(viewModes)) {
      const option = node("option", label);
      option.value = value;
      level.append(option);
    }
    const levelLabel = node("label", "View Mode", "detail-mode");
    levelLabel.append(level);
    content.prepend(levelLabel);
    content.append(specPanel, description);
    if (product.url) {
      const link = node("a", "View on Amazon India", "modal-link");
      link.href = product.url;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      content.append(link);
    } else content.append(node("p", id.startsWith("SAMPLE-") ? "Sample listing" : "Local catalog listing"));
    const controls = node("div", null, "flex flex-wrap gap-2 mt-4 product-ai-controls");
    const provider = select("Explanation style", ["Built-in guide", "AI explanation", "Alternative AI explanation"]);
    const output = node("p", "", "whitespace-pre-wrap mt-3");
    output.setAttribute("role", "status");
    const explain = button("Explain specs", async () => {
      explain.disabled = true;
      const requestedMode = level.value;
      output.textContent = "Preparing explanation…";
      try {
        if (provider.value === "Built-in guide") {
          output.textContent = explainLocally(product, viewModes[level.value]);
          return;
        }
        const result = await api("/ai/explain", { method: "POST", json: {
          productId: id, provider: provider.selectedIndex === 2 ? "zai" : "gemini", level: requestedMode
        } });
        if (level.value === requestedMode) output.textContent = result.text;
      } catch (error) { if (level.value === requestedMode) output.textContent = error.message; }
      finally { explain.disabled = false; }
    });
    controls.append(provider, explain);
    const budget = specComparison(id);
    budget.classList.add("advanced-only");
    const isLaptop = (product.category || selectedCategory) !== "phones";
    const guide = isLaptop ? laptopGuide(product) : null;
    const comparison = isLaptop ? laptopBudgetComparison(product, guide) : null;
    const actions = node("div", null, "product-actions");
    actions.append(saveProductButton(product));
    if (isLaptop) actions.append(compareControl(product));
    headline.append(actions);
    const pricing = priceCheck(product, isLaptop);
    if (guide) {
      specPanel.before(pricing.section, comparison.section, guide);
      content.append(resolutionDemo(product), refreshRateDemo(product), batteryEstimator(product));
    } else {
      content.append(pricing.section);
    }
    content.append(controls, output, budget);
    const renderSpecs = () => {
      const mode = document.body.dataset.view;
      level.value = mode;
      specPanel.hidden = mode === "simple" && isLaptop;
      controls.hidden = specPanel.hidden;
      output.textContent = "";
      pricing.load(specPanel.hidden);
      if (specPanel.hidden) {
        comparison.load();
        return;
      }
      specPanel.replaceChildren(node("h3", mode === "simple" ? "What’s inside" : "Specifications", "font-bold"));
      const essentials = essentialSpecs(specs);
      const shown = mode === "simple" ? simpleSpecs(product)
        : mode === "advanced" || !essentials.length ? specs : essentials;
      if (!shown.length) specPanel.append(node("p", "This listing has no structured specifications."));
      else {
        const list = node("dl", null, "spec-list my-3");
        for (const [label, value, hint] of shown) {
          const detail = node("dd", value);
          if (hint) detail.append(node("small", hint, "spec-hint"));
          list.append(node("dt", label), detail);
        }
        specPanel.append(list);
      }
    };
    content.addEventListener("viewchange", renderSpecs);
    renderSpecs();
  } catch (error) { content.textContent = error.message; }
}

const laptopSpecCards = [
  ["processor", "Running apps", ["cpu model number", "processor model", "processor type", "processor", "cpu", "cpu model"], "This is the part that does the work. A faster one can open apps and finish jobs sooner."],
  ["graphics", "Games and graphics", ["graphics coprocessor", "graphics card", "graphics processor", "gpu", "graphics", "graphics description"], "This part draws the pictures you see. It does extra work when you play a game or edit a video."],
  ["ram", "Keeping apps open", ["ram size", "memory size", "system memory", "ram", "memory", "installed ram memory size", "ram memory installed size", "computer memory size", "ram memory installed"], "Think of memory as desk space. A bigger desk lets you keep more things open while you work."],
  ["storage", "Space for files and apps", ["ssd size", "hard drive size", "storage", "ssd", "hard drive", "hard disk size"], "Storage is like a cupboard for your games, pictures, and homework. A bigger cupboard holds more."],
  ["display", "Screen", ["display", "screen size", "standing screen display size", "screen resolution", "resolution", "maximum display resolution", "native resolution"], "A bigger screen gives you more room to see things. More tiny dots can make words and pictures clearer."],
  ["refreshRate", "Smooth scrolling", ["refresh rate", "screen refresh rate", "display refresh rate", "display refresh rate in hertz"], "A screen shows lots of pictures very quickly, like a flipbook. More pictures each second can make movement look smoother."],
  ["battery", "Battery and charging", ["battery capacity", "battery energy content", "lithium battery energy content", "charging", "charger wattage"], "The battery is like a tank that holds power. A bigger tank can help, and games can use it up faster."],
  ["portability", "Carrying it around", ["item weight", "weight", "product dimensions", "dimensions"], "This tells you how much room and weight the laptop adds to your backpack."],
  ["ports", "What you can plug in", ["ports", "usb ports", "number of usb 2.0 ports", "number of usb 3.0 ports", "hdmi ports", "number of hdmi ports", "total usb ports", "number of ports"], "These are the places you plug in things like a mouse, a charger, or another screen."],
  ["wireless", "Wi-Fi and Bluetooth", ["wireless type", "wi-fi", "wifi", "bluetooth", "wireless connectivity", "computer wireless type"], "Wi-Fi gets you online. Bluetooth lets you use things nearby, like wireless headphones."],
  ["operatingSystem", "Software it comes with", ["operating system", "os"], "This is what you see when the computer starts. It lets you open apps and helps decide which ones will work."],
  ["webcam", "Video calls", ["webcam", "front webcam resolution", "camera", "microphone", "webcam capability"], "The little camera lets people see you on a call. The microphone lets them hear you."]
];

function laptopListingSpecs(product) {
  const entries = Object.entries(product.specs || {});
  const specs = new Map(entries.map(([label, value]) =>
    [label.trim().toLowerCase(), String(value ?? "").trim()]));
  const listing = [product.name, product.description].filter(Boolean).join("\n");
  const fromText = {
    processor: /\b(?:AMD\s+)?Ryzen\s+(?:(?:AI\s+)?[3579]\s+)?\d{3,4}[A-Z]{0,3}\b|\b(?:Intel\s+)?Core\s+(?:Ultra\s+[3579]\s+\d{3}[A-Z]{0,3}|i[3579][- ]\d{4,5}[A-Z]{0,3})\b/i,
    graphics: /\b(?:GeForce\s+)?RTX\s+\d{4}(?:\s+Ti)?\b/i,
    ram: /\b\d+\s*GB\s*(?:of\s+)?(?:DDR[345](?:X)?(?:[- ]\d{4,5})?|LPDDR[345]X?|RAM|system memory)\b/i,
    storage: /\b\d+(?:\.\d+)?\s*(?:TB|GB)\s*(?:(?:PCIe|NVMe|M\.2)\s+){0,3}SSD\b/i,
    refreshRate: /\b\d{2,3}\s*Hz\b(?=[^\n.!?]{0,25}\b(?:display|screen|panel)\b)|\b(?:display|screen|panel)\b[^\n.!?]{0,25}\b\d{2,3}\s*Hz\b/i,
    battery: /\b\d+(?:\.\d+)?\s*Wh\b/i,
    portability: /\b\d+(?:\.\d+)?\s*kg\b/i,
    operatingSystem: /\bWindows\s+(?:10|11)(?:\s+(?:Home|Pro))?\b/i
  };

  return laptopSpecCards.map(([key, label, aliases, hint]) => {
    const values = aliases.flatMap(alias => {
      const value = specs.get(alias);
      if (!value) return [];
      const portCount = /^number of (.+) ports$/.exec(alias);
      if (alias === "total usb ports" && /^\d+$/.test(value)) return [value + " USB ports"];
      if (alias === "number of ports" && /^\d+$/.test(value)) return [value + " ports total"];
      if (key === "refreshRate" && /^\d{2,3}(?:\s*hertz)?$/i.test(value)) return [parseInt(value, 10) + " Hz"];
      return [portCount ? value + " × " + portCount[1].toUpperCase() : value];
    });
    const textMatch = fromText[key]?.exec(listing)?.[0];
    const listedFallback = key === "refreshRate" ? textMatch?.match(/\d{2,3}\s*Hz/i)?.[0] : textMatch;
    const [runtime, runtimeHint] = key === "battery" ? batteryLife(entries, product.description || "") : [];
    const combined = ["display", "portability", "ports", "wireless", "webcam"].includes(key);
    let value = combined ? [...new Set(values)].join(" · ") : values[0];
    if (!value || (key === "processor" && /^\d{3,5}[A-Z]*$/i.test(value))
        || (key === "graphics" && /^(dedicated|integrated)$/i.test(value))
        || (key === "processor" && /^(?:AMD\s+)?Ryzen\s+[3579]$/i.test(value))) {
      value = listedFallback || value;
    }
    if (key === "storage" && /^\d+(?:\.\d+)?\s*(?:GB|TB)$/i.test(value)) {
      const type = specs.get("hard disk description") || specs.get("storage type") || "";
      if (/\b(?:SSD|Solid State Drive)\b/i.test(type)) value += " SSD";
      else if (textMatch?.replace(/\s/g, "").toLowerCase().startsWith(value.replace(/\s/g, "").toLowerCase())) {
        value = textMatch;
      }
    }
    const usesRuntime = key === "battery" && !value && runtime !== "Battery life unavailable";
    if (usesRuntime) value = runtime;
    if (key === "display") value = value?.replace(/(\d+)[_ ]*[x×][_ ]*(\d+)/gi, "$1 × $2");

    const explanation = usesRuntime ? runtimeHint : laptopSpecExplanation(key, value, hint);
    return { key, label, value, explanation };
  });
}

function laptopGuide(product) {
  const section = node("section", null, "simple-only laptop-guide");
  const cards = node("div", null, "laptop-spec-cards");
  for (const { key, label, value, explanation } of laptopListingSpecs(product)) {
    const card = node("article", null, "laptop-spec-card");
    card.append(node("h4", label), node("p", value || "Not listed", "laptop-spec-value"),
      node("p", explanation, "spec-hint"));
    if (key === "storage") card.append(node("p", storageExpansion(product), "spec-hint"));
    if (laptopComparisonMetrics.some(metric => metric.key === key)) {
      const caption = node("p", null, "laptop-spec-comparison");
      caption.dataset.comparisonSpec = key;
      caption.hidden = true;
      card.append(caption);
    }
    cards.append(card);
  }
  section.append(node("h3", "What’s inside", "font-bold"), cards);
  return section;
}

const laptopComparisonMetrics = [
  { key: "ram", label: "Keeping apps open", advantage: "More memory", unit: "GB", otherUnits: /GB/i },
  { key: "storage", label: "Space for photos and files", advantage: "More storage", unit: "GB", otherUnits: /TB|GB/i },
  { key: "refreshRate", label: "Smooth scrolling", advantage: "Screen updates more often", unit: "Hz", otherUnits: /Hz/i },
  { key: "portability", label: "Carrying it around", advantage: "Lighter", unit: "kg", otherUnits: /kg|kilograms?/i, lowerIsBetter: true }
];

function comparisonAmount(value, metric) {
  const unit = metric.otherUnits.source;
  const match = value?.match(new RegExp(`(?:^|[^0-9.])(\\d+(?:\\.\\d+)?)\\s*(${unit})\\b`, "i"));
  if (!match || Number(match[1]) <= 0) return undefined;
  return Number(match[1]) * (/^TB$/i.test(match[2]) ? 1000 : 1);
}

function listingPrice(value) {
  const match = /^(?:₹\s*)?([\d,]+(?:\.\d+)?)$/.exec(value?.trim());
  const price = Number(match?.[1].replaceAll(",", ""));
  return Number.isFinite(price) && price > 0 ? price : undefined;
}

function compareLaptopListings(product, candidates, min, max) {
  const reading = listing => new Map(laptopListingSpecs(listing).map(({ key, value }) => [key, value]));
  const current = reading(product);
  const peers = new Map();
  for (const candidate of candidates) {
    const price = listingPrice(candidate.price);
    if (!candidate.id || candidate.id === product.id || price === undefined || price < min || price > max) continue;
    peers.set(candidate.id, reading(candidate));
  }
  return laptopComparisonMetrics.flatMap(metric => {
    const amount = comparisonAmount(current.get(metric.key), metric);
    if (amount === undefined) return [];
    const known = [...peers.values()].map(peer => comparisonAmount(peer.get(metric.key), metric))
      .filter(value => value !== undefined);
    if (known.length < 3) return [];
    const ahead = known.filter(value => metric.lowerIsBetter ? amount < value : amount > value).length;
    const tied = known.filter(value => amount === value).length;
    return [{ ...metric, amount, ahead, tied, behind: known.length - ahead - tied, total: known.length }];
  });
}

function processorModel(listing) {
  return laptopListingSpecs(listing).find(spec => spec.key === "processor")?.value
    ?.match(/\b(?:Ultra\s+[3579]\s+\d{3}[A-Z]{0,3}|i[3579][- ]\d{4,5}[A-Z]{0,3}|\d{3,4}(?:HX|HS|U|H|X|G|P))\b/i)?.[0]
    .toLowerCase().replace(/[- ]/g, "");
}

function processorPriceComparison(product, candidates, min, max) {
  const model = processorModel(product);
  if (!model) return null;
  const alternatives = candidates.flatMap(candidate => {
    const price = listingPrice(candidate.price);
    return candidate.id !== product.id && price >= min && price <= max && processorModel(candidate) === model
      ? [{ candidate, price }] : [];
  });
  return alternatives.sort((a, b) => a.price - b.price)[0] ?? null;
}

// Individual Geekbench 6 Windows runs. Keep each score tied to its public result.
const processorTests = new Map([
  ["8940hx", [14743, 18440101]],
  ["i914900hx", [19911, 19129649]],
  ["ultra9275hx", [16059, 10509406]],
  ["ultra7255hx", [14266, 17844188]],
  ["9955hx", [14404, 17893543]],
  ["i51235u", [5201, 16930321]],
  ["7730u", [6034, 18979120]]
]);

function processorSpeedCard(product, candidates, min, max) {
  const currentModel = processorModel(product);
  const baseline = processorTests.get(currentModel);
  const byModel = new Map();
  for (const candidate of candidates) {
    const price = listingPrice(candidate.price);
    if (candidate.id === product.id || price === undefined || price < min || price > max) continue;
    const model = processorModel(candidate);
    const test = processorTests.get(model);
    if (model === currentModel || !test || price >= (byModel.get(model)?.price ?? Infinity)) continue;
    byModel.set(model, { candidate, price, test });
  }
  const card = node("article", null, "laptop-spec-card laptop-comparison-card");
  card.append(node("h4", "Is there a faster processor for this budget?"));
  if (!baseline || !byModel.size) {
    card.append(node("p", "No matching speed-test results for this laptop and another one in this price range."));
    return card;
  }

  const peers = [...byModel.values()].sort((a, b) => b.test[0] - a.test[0]).slice(0, 3);
  const nearest = peers[0];
  const difference = Math.round(100 * (nearest.test[0] / baseline[0] - 1));
  card.append(node("strong", difference > 0
    ? `The best match scored ${difference}% higher in this speed test at ${money.format(nearest.price)}.`
    : difference < 0 ? `The best match scored ${-difference}% lower in this speed test.`
      : "The best match scored about the same in this speed test."));
  const maxScore = Math.max(baseline[0], nearest.test[0]);
  const rows = node("ul", null, "processor-test-rows");
  for (const { candidate, price, test } of [
    { candidate: product, price: listingPrice(product.price), test: baseline }, ...peers
  ]) {
    const own = candidate.id === product.id;
    const row = node("li");
    const name = own ? node("strong", "This laptop")
      : deviceLink(candidate.id, candidate.name, "modal-link", "laptops");
    const bar = node("meter", String(test[0]));
    Object.assign(bar, { min: 0, max: maxScore, value: test[0] });
    bar.setAttribute("aria-label", own ? "This laptop’s processor test score" : "Other laptop’s processor test score");
    row.append(name, node("p", money.format(price)), bar,
      linkTo(`https://browser.geekbench.com/v6/cpu/${test[1]}`, `Test score ${test[0].toLocaleString("en-IN")}`, "modal-link"));
    rows.append(row);
  }
  card.append(rows, node("p", "Longer bars mean a higher score on demanding tasks. These are individual Geekbench 6 tests. Cooling and power settings can change results.", "spec-hint"));
  return card;
}

function processorPriceCard(product, match) {
  const card = node("article", null, "laptop-spec-card laptop-comparison-card");
  card.append(node("h4", "Can I pay less for the same processor?"));
  if (!match) {
    card.append(node("p", "No nearby-priced listing with the same exact processor was found. Different processors need measured speed tests for a fair comparison."));
    return card;
  }
  const saving = listingPrice(product.price) - match.price;
  card.append(node("strong", saving > 0 ? `Same processor for ${money.format(saving)} less.`
    : `Lowest other price we found with the same processor · ${money.format(match.price)}.`));
  card.append(deviceLink(match.candidate.id, match.candidate.name, "modal-link", "laptops"));
  card.append(node("p", "Check memory, storage, and warranty as well. They can differ between laptops.", "spec-hint"));
  return card;
}

function processorReview(product, products, min, max) {
  const panel = node("section", null, "laptop-spec-card laptop-upgrade");
  const output = node("div", null, "laptop-upgrade-result");
  output.setAttribute("aria-live", "polite");
  panel.append(node("h4", "Is this processor good for the price?"), output);

  const model = processorModel(product);
  const evidence = listing => ({
    price: listingPrice(listing.price),
    processorTestScore: processorTests.get(processorModel(listing))?.[0] ?? null
  });
  const current = evidence(product);
  const byModel = new Map();
  for (const candidate of products) {
    if (!candidate.id || candidate.id === product.id) continue;
    const candidateModel = processorModel(candidate);
    const specs = evidence(candidate);
    const sameProcessor = Boolean(model && model === candidateModel);
    if (!(specs.price >= min && specs.price <= max)) continue;
    if (!sameProcessor && !(current.processorTestScore && specs.processorTestScore)) continue;
    if (specs.price >= (byModel.get(candidateModel)?.specs.price ?? Infinity)) continue;
    byModel.set(candidateModel, { candidate, specs, sameProcessor });
  }
  const alternatives = [...byModel.values()].sort((a, b) => a.specs.price - b.specs.price).slice(0, 5);
  if (!alternatives.length) {
    output.append(node("p", "We couldn’t find enough matching processor or speed-test results to judge this price."));
    return panel;
  }

  output.textContent = "Reviewing processor test results and prices…";
  void review();
  return panel;

  async function review() {
    try {
      const advice = await api("/ai/upgrade-review", { method: "POST", json: {
        processorOnly: true, current, alternatives: alternatives.map(({ specs, sameProcessor }) => ({ specs, sameProcessor }))
      } });
      output.replaceChildren(node("p", "AI summary · " + advice.text));
      const option = alternatives[advice.choice];
      if (option) {
        output.append(deviceLink(option.candidate.id, option.candidate.name, "modal-link", "laptops"),
          node("p", money.format(option.specs.price)));
        const rankings = compareLaptopListings(option.candidate, [product, ...products], min, max)
          .filter(item => item.ahead > 0).sort((a, b) => b.ahead / b.total - a.ahead / a.total).slice(0, 2);
        if (rankings.length) {
          const list = node("ul", null, "laptop-upgrade-rankings");
          for (const item of rankings) list.append(node("li", laptopComparisonCaption(item)));
          output.append(list);
        }
      }
    } catch {
      output.textContent = "The AI summary is unavailable. You can still compare prices and test scores below.";
    }
  }
}

function laptopBudgetComparison(product, guide) {
  const section = node("section", null, "simple-only laptop-guide laptop-budget");
  const status = node("p");
  status.setAttribute("role", "status");
  const charts = node("div", null, "laptop-spec-cards");
  const retry = button("Retry comparison", load, "control laptop-budget-retry");
  retry.hidden = true;
  section.append(node("h3", "How it compares at this price", "font-bold"), status, charts, retry);
  const price = listingPrice(product.price);
  const min = Math.ceil((price ?? 0) * 0.7);
  const max = Math.floor((price ?? 0) * 1.3);
  let requested = false;

  async function load() {
    if (requested) return;
    requested = true;
    if (!price) {
      status.textContent = "A listed price is needed to compare this laptop.";
      return;
    }
    retry.hidden = true;
    status.textContent = "Looking for laptops at similar prices…";
    try {
      const filters = new URLSearchParams({ category: "laptops", minPrice: min, maxPrice: max });
      if (/\bgaming laptop\b/i.test(product.name)) filters.set("q", "gaming laptop");
      const { products, source } = await api("/products?" + filters);
      const sameSource = product.id.startsWith("SAMPLE-") ? source === "sample"
        : /^[A-Z0-9]{10}$/.test(product.id) ? source === "amazon" : source === "catalog";
      const comparisons = sameSource ? compareLaptopListings(product, products, min, max) : [];
      if (!sameSource) {
        status.textContent = "No matching catalog was available for this price comparison.";
        return;
      }
      const labels = { amazon: "Amazon India search results", catalog: "local catalog", sample: "sample listings" };
      status.textContent = `Compared with ${labels[source]} from ${money.format(min)} to ${money.format(max)}. Each bar uses laptops that list that detail.`;
      section.insertBefore(processorReview(product, products, min, max), charts);
      charts.append(processorPriceCard(product, processorPriceComparison(product, products, min, max)),
        processorSpeedCard(product, products, min, max));
      for (const item of comparisons) {
        charts.append(laptopComparisonChart(item));
        const caption = guide.querySelector(`[data-comparison-spec="${item.key}"]`);
        if (caption) {
          caption.textContent = laptopComparisonCaption(item);
          caption.hidden = false;
        }
      }
    } catch {
      status.textContent = "The price comparison couldn’t load.";
      retry.hidden = false;
      requested = false;
    }
  }
  return { section, load };
}

function laptopComparisonCaption({ advantage, ahead, tied, total }) {
  if (ahead) {
    const share = total >= 10 ? `${Math.round(ahead * 100 / total)}% of laptops in this price range (${ahead} of ${total} compared)`
      : `${ahead} of ${total} laptops compared in this price range`;
    return `${advantage} than ${share}.`;
  }
  return tied === total ? `Same as all ${total} laptops compared in this price range.`
    : `None of the ${total} laptops compared in this price range ranked lower on this spec.`;
}

function laptopComparisonChart(item) {
  const { label, amount, unit, ahead, tied, behind } = item;
  const card = node("article", null, "laptop-spec-card laptop-comparison-card");
  const displayAmount = unit === "GB" && amount >= 1000 ? `${amount / 1000} TB` : `${amount} ${unit}`;
  const bar = node("div", null, "laptop-comparison-bar");
  bar.setAttribute("aria-hidden", "true");
  const legend = node("ul", null, "laptop-comparison-legend");
  const labels = {
    ram: ["Less memory", "More memory"],
    storage: ["Less storage", "More storage"],
    refreshRate: ["Lower refresh rate", "Higher refresh rate"],
    portability: ["Heavier", "Lighter"]
  };
  const [lower, higher] = labels[item.key];
  for (const [kind, count, text] of [
    ["ahead", ahead, lower], ["tied", tied, "Same"], ["behind", behind, higher]
  ]) {
    if (!count) continue;
    const segment = node("span", null, kind);
    segment.style.flexGrow = count;
    bar.append(segment);
    const item = node("li", `${text} · ${count}`, kind);
    legend.append(item);
  }
  card.append(node("h4", label), node("p", `This laptop · ${displayAmount}`), node("strong", laptopComparisonCaption(item)), bar, legend);
  return card;
}

function storageExpansion(product) {
  const specs = Object.entries(product.specs || {});
  const explicit = specs.find(([label]) => /^(?:spare|free|empty|available|additional)\s+(?:(?:m\.2|ssd|nvme)\s+){1,2}slots?$/i.test(label.trim()));
  if (explicit) {
    const count = String(explicit[1]).trim();
    if (/^(?:0|no|none)$/i.test(count)) return "The listing says there’s no empty spot for a second storage drive.";
    if (/^(?:[1-9]\d*|yes)$/i.test(count)) return "The listing says there’s an empty spot for a second storage drive, so you can add more room later.";
  }
  const listing = [product.name, product.description].filter(Boolean).join("\n");
  const spare = "(?:spare|free|empty|additional|second)\\s+(?:(?:M\\.2|NVMe|SSD)\\s+){1,2}slots?";
  if (new RegExp(`\\b(?:no|without)\\s+(?:an?\\s+)?${spare}\\b`, "i").test(listing)) {
    return "The listing says there’s no empty spot for a second storage drive.";
  }
  if (new RegExp(`\\b${spare}\\b`, "i").test(listing)) {
    return "The listing mentions a second spot for storage. Check if that spot is empty on this laptop.";
  }
  return "The listing doesn’t say if there’s an empty spot for a second storage drive.";
}

function laptopSpecExplanation(key, value, hint) {
  const amount = Number(value?.match(/\d+(?:\.\d+)?/)?.[0]);
  if (key === "ram" && /GB\b/i.test(value) && amount > 0) {
    if (amount >= 32) return "Like having a big desk. You can keep lots of web pages open while working on big photo or video projects.";
    if (amount >= 16) return "You can talk on a video call, keep lots of web pages open, or edit photos. Big video projects may feel easier with 32 GB.";
    if (amount >= 8) return "This is enough for homework and browsing the web. It can slow down when you open lots of things at once.";
    return "Better for one or two things at a time, like writing homework or opening a few web pages.";
  }
  if (key === "storage" && /(?:GB|TB)\b/i.test(value) && amount > 0) {
    const gb = /TB\b/i.test(value) ? amount * 1000 : amount;
    if (gb >= 1000) return "Think of it as a big cupboard. There’s room for lots of photos, videos, and several big games. The computer keeps some space for its own files.";
    if (gb >= 500) return "There’s room for homework, apps, and photos, plus a few big games or videos.";
    return "There’s room for homework and simple apps. Big games or videos can fill it up fast.";
  }
  if (key === "refreshRate" && /Hz\b/i.test(value) && amount > 0) {
    return `The screen can show up to ${amount} new pictures each second, like a very fast flipbook.`
      + (amount > 60 ? " Moving down a page can look smoother than on a screen that shows 60 pictures a second." : "");
  }
  if (key === "portability") {
    const weight = value?.match(/(\d+(?:\.\d+)?)\s*(kg|kilograms?|g|grams?)\b/i);
    if (weight && Number(weight[1]) > 0) {
      const kg = Number(weight[1]) / (/^g/i.test(weight[2]) ? 1000 : 1);
      const liters = Math.max(.1, Math.round(kg * 10) / 10);
      return `About as heavy as ${liters} ${liters === 1 ? "litre" : "litres"} of bottled water. Your bag will feel a little heavier with the charger in it, too.`;
    }
  }
  if (key === "graphics" && /\b(?:RTX\s+\d{4}|dedicated)\b/i.test(value)) {
    return "It has a separate helper that draws pictures. That can help games look smoother and make editing videos easier.";
  }
  return hint;
}

const specGuide = {
  Processor: ["Runs the apps you use.", "Affects responsiveness and how quickly demanding apps finish work.", "Compare benchmarks for your workload and the exact processor model."],
  RAM: ["Helps keep several apps open at once.", "More memory helps with large files, apps, and browser tabs.", "Check memory type, bandwidth, channel configuration, and upgradeability."],
  Storage: ["Holds apps, photos, and files.", "More capacity leaves room for large games, videos, and backups.", "Confirm the drive interface and whether capacity can be expanded."],
  Graphics: ["Helps draw games, photos, and video.", "A dedicated GPU can help with games and creative software.", "Check graphics memory, power limits, and application benchmarks for the exact device."],
  Display: ["The screen you look at.", "Resolution and panel type affect detail and appearance.", "Check measured brightness, colour coverage, and refresh rate for the exact panel."]
};

const simpleLabels = {
  Processor: "Running apps", RAM: "Keeping apps open", Storage: "Space for photos and files",
  Display: "Screen", Graphics: "Games and graphics", "Rear camera": "Rear camera"
};

function essentialSpecs(specs) {
  const important = /^(?:processor(?: type| model| brand)?|cpu|ram(?: size)?|memory(?: size)?|system memory|storage|hard drive(?: size)?|ssd(?: size)?|display|screen size|screen resolution|refresh rate|graphics(?: card| processor| coprocessor| description)?|gpu|battery(?: capacity| life)?|average battery life(?: \(in hours\))?|rear camera|item weight|weight)$/i;
  return specs.filter(([label]) => important.test(label.trim()));
}

function simpleSpecs(product) {
  const specs = Object.entries(product.specs || {});
  const used = new Set();
  const rows = [];
  for (const [label, value] of essentialSpecs(specs)) {
    const lower = label.toLowerCase();
    let type = label;
    if (/^(?:processor|cpu)/.test(lower)) type = "Processor";
    else if (/^(?:ram|memory|system memory)/.test(lower)) type = "RAM";
    else if (/^(?:storage|hard drive|ssd)/.test(lower)) type = "Storage";
    else if (/^(?:display|screen size)/.test(lower)) type = "Display";
    else if (/^(?:graphics|gpu)/.test(lower)) type = "Graphics";
    if (!Object.hasOwn(simpleLabels, type) || used.has(type)) continue;
    used.add(type);
    rows.push([simpleLabels[type], value, specGuide[type]?.[0]]);
  }
  const [value, hint] = batteryLife(specs, product.description || "");
  rows.push(["Battery life", value, hint]);
  return rows;
}

function batteryLife(specs, description) {
  const hour = "(?:hours?|hrs?|h)";
  const numeric = "(?<![0-9.])([0-9]{1,2}(?:\\.[0-9]+)?)";
  const duration = new RegExp(numeric + "\\s*" + hour + "\\b", "i");
  const range = new RegExp(numeric + "\\s*(?:" + hour + "\\s*)?(?:–|—|-|to)\\s*" + numeric
    + "\\s*" + hour + "\\b", "i");
  const modelRows = specs.filter(([key]) => /battery/i.test(key) && !/series|capacity|watt|mAh|source|workload|test/i.test(key));
  const seriesRows = specs.filter(([key]) => /series.*battery life|battery life.*series/i.test(key));
  const described = description.match(/\bbattery (?:life|runtime)\b(?:[^\n.!?]|\.(?=\d)){0,65}/gi) || [];
  const read = (value, provenance, context = "") => {
    const text = String(value).trim();
    if (/\b(?:charge[sd]?|charging|recharge[sd]?|recharging|warranty|standby)\b/i.test(text)) return null;
    const usage = text.match(/(?:video playback|web browsing|light use|mixed use|gaming|streaming)/i)?.[0];
    const note = [provenance, context || usage].filter(Boolean).join(" · ");
    const estimate = range.exec(text);
    if (estimate && Number(estimate[1]) > 0 && Number(estimate[2]) > Number(estimate[1])) {
      return [estimate[1] + "–" + estimate[2] + " hours", note];
    }
    const single = duration.exec(text);
    if (single && Number(single[1]) > 0) {
      return [/\b(?:up to|maximum|max)\b/i.test(text) ? "Up to " + single[1] + " hours" : single[1] + " hours", note];
    }
    return null;
  };
  const context = specs.find(([key]) => /battery (?:test|workload|source)/i.test(key))?.[1];
  const candidates = [
    ...modelRows.map(([key, value]) => read(
      /\((?:in )?hours\)$/i.test(key) && /^\d+(?:\.\d+)?$/.test(String(value).trim()) ? value + " hours" : value,
      "Listing claim. Actual use can vary.", context
    )),
    ...described.map(text => read(text, "Listing claim. Actual use can vary.")),
    ...seriesRows.map(([, value]) => read(value, "Series estimate. This configuration may differ.", context))
  ].filter(Boolean);
  return candidates.find(([value]) => value.includes("–")) || candidates[0]
    || ["Battery life unavailable", "This listing does not give enough information to estimate hours."];
}

const cpuPower = {
  U: { idle: [2, 5], loaded: [12, 28] },
  H: { idle: [3, 8], loaded: [22, 55] },
  HS: { idle: [2, 6], loaded: [20, 45] },
  HX: { idle: [4, 10], loaded: [30, 65] }
};

function batteryInputs(product) {
  const fields = Object.entries(product.specs || {});
  const sources = fields.filter(([key]) => /battery|lithium/i.test(key) && !/charger|adapter/i.test(key));
  const listing = [product.name, product.description].filter(Boolean).join("\n");
  const capacitySources = [...sources, ["listing", listing]];
  const read = (entries, pattern) => {
    for (const [, value] of entries) {
      const match = String(value).match(pattern);
      if (match) return Number(match[1].replaceAll(",", ""));
    }
    return null;
  };
  const processor = [product.name, ...fields.filter(([key]) => /cpu|processor/i.test(key)).map(([, value]) => value)]
    .filter(Boolean).join(" ");
  const model = processor.match(/\b(?:Ryzen\s+AI\s+\d+\s+(HX|HS)\s+\d+|(?:i[3579][- ]|Ryzen\s+[3579]\s+|Core\s+Ultra\s+[3579]\s+)?\d{3,5}(HX|HS|H|U))\b/i);
  return {
    wh: read(capacitySources, /(?<![\d.,])(\d+(?:\.\d+)?)\s*(?:Wh|watt[- ]hours?)\b/i),
    mah: read(capacitySources, /(?<![\d.,])(\d[\d,]*(?:\.\d+)?)\s*mAh\b/i),
    volts: read(sources.filter(([key, value]) => /battery.*(?:voltage|spec)|nominal/i.test(key + " " + value)
      && !/charger|adapter|input|output/i.test(key + " " + value)), /(?<![\d.])(\d+(?:\.\d+)?)\s*(?:V|volts?)\b/i),
    family: (model?.[1] || model?.[2] || "").toUpperCase()
  };
}

function estimateBatteryHours(wh, mah, volts, family, load) {
  const energy = wh || (mah && volts ? mah * volts / 1000 : 0);
  if (energy <= 0 || !Object.hasOwn(cpuPower, family)) return null;
  const profile = cpuPower[family];
  const fraction = load / 100;
  const power = profile.idle.map((idle, i) => idle + (profile.loaded[i] - idle) * fraction);
  // Add an illustrative base draw for the rest of the laptop and allow for usable pack capacity.
  return { min: energy * .85 / (power[1] + 12), max: energy * .95 / (power[0] + 5), energy };
}

function batteryEstimator(product) {
  const initial = batteryInputs(product);
  const section = node("details", null, "battery-estimator simple-only");
  section.append(node("summary", "How long could it run unplugged?"));
  const capacityText = [
    initial.wh ? `${initial.wh} Wh` : "",
    initial.mah ? `${initial.mah.toLocaleString("en-IN")} mAh` : "",
    initial.volts ? `${initial.volts} V battery voltage` : ""
  ].filter(Boolean).join(" · ");
  if (capacityText) section.append(node("p", "Listed battery · " + capacityText));
  section.open = Boolean(initial.wh || initial.mah);
  const controls = node("div", null, "grid gap-2 mt-3");
  const family = select("Processor series", Object.keys(cpuPower));
  const chooseFamily = node("option", "Choose processor series");
  chooseFamily.value = "";
  family.prepend(chooseFamily);
  family.value = initial.family;
  const familyLabel = node("label", "Letters after the processor number", "grid gap-1");
  familyLabel.append(family);
  const capacity = node("input", null, "control");
  Object.assign(capacity, { type: "number", min: "0.1", max: "50000", step: "any",
    value: initial.wh || initial.mah || "" });
  const capacityLabel = node("label", "Battery capacity", "grid gap-1");
  capacityLabel.append(capacity);
  const unit = select("Battery capacity unit", ["Wh", "mAh"]);
  unit.value = initial.wh || !initial.mah ? "Wh" : "mAh";
  const unitLabel = node("label", "Capacity unit", "grid gap-1");
  unitLabel.append(unit);
  const volts = node("input", null, "control");
  Object.assign(volts, { type: "number", min: "1", max: "30", step: "any", value: initial.volts || "" });
  const voltageLabel = node("label", "Nominal battery voltage (V)", "grid gap-1");
  voltageLabel.append(volts);
  const fields = node("div", null, "battery-fields");
  fields.append(familyLabel, capacityLabel, unitLabel, voltageLabel);
  const useCases = [
    ["Email, browsing and documents", 15],
    ["Video calls and several apps", 40],
    ["Demanding apps", 75]
  ];
  const load = select("What will you use it for?", useCases.map(([label]) => label));
  const loadLabel = node("label", "What will you use it for?", "grid gap-1");
  loadLabel.append(load);
  const result = node("p", "", "battery-result");
  result.setAttribute("role", "status");
  const assumptions = node("p", "", "spec-hint");

  const update = () => {
    const usingMah = unit.value === "mAh";
    voltageLabel.hidden = !usingMah;
    const percent = useCases[load.selectedIndex][1];
    const amount = Number(capacity.value);
    const validCapacity = capacity.validity.valid && amount > 0 && (usingMah || amount <= 200);
    const validVoltage = !usingMah || (volts.validity.valid && Number(volts.value) > 0);
    const hours = validCapacity && validVoltage
      ? estimateBatteryHours(usingMah ? 0 : amount, usingMah ? amount : 0, Number(volts.value), family.value, percent)
      : null;
    assumptions.textContent = "";
    if (!hours) {
      result.textContent = usingMah && !validVoltage ? "Enter the nominal voltage printed on the battery label to use mAh."
        : !validCapacity ? "Enter the battery capacity from the listing or battery label."
        : "Choose the supported letters at the end of the processor model.";
      return;
    }
    const minutes = n => Math.round(n * 60);
    const lower = Math.max(0, minutes(hours.min));
    const upper = Math.max(lower + 1, minutes(hours.max));
    result.textContent = (lower / 60).toFixed(1) + "–" + (upper / 60).toFixed(1) + " hours estimated";
    assumptions.textContent = "Uses about " + Math.round(hours.energy) + " Wh, assumed " + family.value
      + " processor power, and typical screen and system power. Heavy graphics use, brightness, battery wear, and power settings can change the result.";
  };

  controls.append(fields, loadLabel, result, assumptions);
  section.append(controls);
  controls.addEventListener("input", update);
  controls.addEventListener("change", update);
  update();
  return section;
}

function screenResolution(product) {
  const specs = new Map(Object.entries(product.specs || {}).map(([key, value]) => [key.trim().toLowerCase(), value]));
  const candidates = ["native resolution", "screen resolution", "display resolution", "resolution",
    "display maximum resolution", "maximum display resolution", "display"].map(key => specs.get(key));
  const description = [product.name, product.description].filter(Boolean).join("\n");
  candidates.push(description.match(/\b(?:screen|display|resolution|panel)\b[^\n;]{0,35}\b\d{3,4}[_ ]*[x×][_ ]*\d{3,4}\b|\b\d{3,4}[_ ]*[x×][_ ]*\d{3,4}\b[^\n;]{0,25}\b(?:pixels|screen|display|panel)\b/i)?.[0]);
  for (const value of candidates) {
    const match = String(value ?? "").match(/\b(\d{3,4})[_ ]*[x×][_ ]*(\d{3,4})\b/i);
    if (!match) continue;
    const [, width, height] = match.map(Number);
    if (width >= 800 && height >= 600 && width >= height) return [width, height];
  }
  return null;
}

function resolutionDemo(product) {
  const section = node("section", null, "simple-only laptop-guide");
  const resolution = screenResolution(product);
  const grid = node("div", null, "laptop-spec-cards resolution-grid");
  const sample = new Image();
  section.append(node("h3", "See how screen sharpness can look", "font-bold"));
  section.append(node("p", resolution
    ? "Compare the edges of the numbers and the tiny fern leaves. Each card shows the same close-up, enlarged so you can see the pixels."
    : "The listing doesn’t give an exact pixel count. These examples show how screen detail can differ."));
  const references = [[1280, 720, "HD"], [1920, 1080, "Full HD"], [2560, 1440, "Quad HD"]];
  if (resolution && !references.some(([width, height]) => width === resolution[0] && height === resolution[1])) {
    references.push([...resolution, "This laptop"]);
  }
  references.sort((a, b) => a[0] * a[1] - b[0] * b[1]);
  for (const [width, height, label] of references) {
    const listed = resolution?.[0] === width && resolution[1] === height;
    const card = node("article", null, "laptop-spec-card resolution-card");
    if (listed) card.classList.add("listed-resolution");
    const count = (width * height / 1_000_000).toLocaleString("en-IN", { maximumFractionDigits: 1 });
    card.append(node("h4", listed && label !== "This laptop" ? label + " · This laptop" : label),
      node("p", `${width} × ${height} · ${count} million pixels`), resolutionSample(width, height, sample));
    grid.append(card);
  }
  sample.addEventListener("error", () => {
    grid.querySelectorAll("canvas").forEach(canvas => { canvas.hidden = true; });
    section.append(node("p", "The comparison photo couldn’t load."));
  }, { once: true });
  sample.src = "/images/resolution-bookshop.jpg";
  section.append(grid, node("p", "Enlarged to make the difference easier to see. Screen size, scaling, and viewing distance also affect sharpness.", "spec-hint"));
  return section;
}

function resolutionSample(width, height, sample) {
  const canvas = node("canvas", null, "resolution-sample");
  // Simulate a magnified crop at pixel densities proportional to each resolution.
  canvas.width = Math.round(Math.sqrt(width * height / (1920 * 1080)) * 48);
  canvas.height = Math.round(canvas.width / 2);
  canvas.setAttribute("aria-hidden", "true");
  sample.addEventListener("load", () => {
    const context = canvas.getContext("2d");
    if (!context) return;
    context.imageSmoothingQuality = "high";
    const { naturalWidth, naturalHeight } = sample;
    context.drawImage(sample, naturalWidth * .38, naturalHeight * .30,
      naturalWidth * .53, naturalHeight * .53, 0, 0, canvas.width, canvas.height);
  }, { once: true });
  return canvas;
}

function refreshRateDemo(product) {
  const section = node("section", null, "laptop-guide refresh-guide");
  section.append(node("h3", "See how smooth scrolling can look", "font-bold"));
  const rateSpec = laptopSpecCards.find(([key]) => key === "refreshRate");
  const labels = new Set(rateSpec[2]);
  const listed = Object.entries(product.specs || {}).filter(([key]) => labels.has(key.trim().toLowerCase()))
    .flatMap(([, value]) => String(value).match(/\d{2,3}(?=\s*(?:Hz|hertz)\b)|^\d{2,3}$/gi) || []);
  const extracted = laptopListingSpecs(product).find(({ key }) => key === "refreshRate")?.value;
  const rates = [...new Set([...listed, ...(extracted?.match(/\d{2,3}(?=\s*Hz\b)/gi) || [])].map(Number))]
    .filter(rate => rate >= 30 && rate <= 500).sort((a, b) => a - b);
  if (!rates.length) {
    section.append(node("p", "The listing gives no refresh rate. These are examples for comparison."));
  }
  const grid = node("div", null, "laptop-spec-cards refresh-demo");
  const toggle = button("Play motion demo", () => {
    const playing = grid.classList.toggle("is-playing");
    toggle.textContent = playing ? "Pause motion demo" : "Play motion demo";
    toggle.setAttribute("aria-pressed", String(playing));
  }, "control refresh-toggle");
  toggle.setAttribute("aria-pressed", "false");
  for (const rate of [...new Set([60, 120, 240, ...rates])].sort((a, b) => a - b)) {
    const card = node("article", null, "laptop-spec-card");
    if (rates.includes(rate)) card.classList.add("listed-resolution");
    const track = node("div", null, "refresh-track");
    track.setAttribute("aria-hidden", "true");
    const marker = node("span", null, "refresh-marker");
    marker.style.setProperty("--refresh-steps", rate);
    track.append(marker);
    const snapshots = node("div", null, "refresh-snapshots");
    snapshots.setAttribute("aria-hidden", "true");
    for (let frame = 0; frame < rate / 10; frame++) {
      const tick = node("span");
      tick.style.left = `${1000 * frame / rate}%`;
      snapshots.append(tick);
    }
    card.append(node("h4", `${rate} times per second`), track, snapshots,
      node("p", rates.includes(rate) ? `Listed for this laptop · ${rate} Hz` : "Example for comparison"));
    grid.append(card);
  }
  section.append(node("p", "Each tick shows one screen update over a tenth of a second. You can also play the demo. Your current screen limits how much difference the moving dots can show."), toggle, grid);
  return section;
}

function explainLocally(product, level) {
  if (level === "Simple") {
    return simpleSpecs(product).map(([label, value, hint]) =>
      label + " · " + value + (hint ? "\n" + hint : "")).join("\n\n")
      || "A built-in explanation is unavailable for this listing.";
  }
  const index = ["Simple", "Intermediate", "Advanced"].indexOf(level);
  const lines = Object.entries(product.specs || {}).flatMap(([label, value]) => {
    if (!Object.hasOwn(specGuide, label)) return [];
    return [label + " · " + value + "\n" + specGuide[label][index]];
  });
  return lines.length ? lines.join("\n\n") : "A built-in explanation is unavailable for the specifications in this listing.";
}

function specComparison(id) {
  const section = node("section", null, "price-check grid gap-2 mt-4");
  const load = button("Compare specs in this budget", async () => {
    load.disabled = true;
    output.textContent = "Checking comparable devices…";
    try {
      const items = await api("/products/" + encodeURIComponent(id) + "/spec-comparison");
      output.replaceChildren();
      if (!items.length) output.textContent = "Too few comparable specs are available.";
      else {
        output.append(node("p", (id.startsWith("SAMPLE-") ? "Illustrative devices" : "Local catalog devices") + " in the same category and within 30% of the listed price."));
        for (const item of items) {
          const label = node("label", item.spec + " · More capacity than " + item.lower + " of " + item.peers + " comparable devices");
          const meter = node("meter", item.lower + " of " + item.peers, "block w-full");
          Object.assign(meter, { min: 0, max: item.peers, value: item.lower });
          label.append(meter);
          output.append(label);
        }
      }
    } catch (error) { output.textContent = error.message; }
    finally { load.disabled = false; }
  });
  const output = node("div", null, "grid gap-2");
  output.setAttribute("aria-live", "polite");
  section.append(load, output);
  return section;
}

function priceComparisonBars(current, original, typical) {
  const prices = [
    ["Listing price", current],
    ["Retailer’s original price", original],
    ["Typical seller offer", typical]
  ].filter(([, price]) => price != null);
  if (prices.length < 2) return null;
  const bars = node("ul", null, "processor-test-rows price-comparison-bars");
  const max = Math.max(...prices.map(([, price]) => price));
  for (const [label, price] of prices) {
    const row = node("li");
    const meter = node("meter", money.format(price));
    Object.assign(meter, { min: 0, max, value: price });
    meter.setAttribute("aria-label", label);
    row.append(node("span", `${label} · ${money.format(price)}`), meter);
    bars.append(row);
  }
  return bars;
}

function priceCheck(product, isLaptop) {
  const section = node("section", null, "price-check grid gap-2 mt-4");
  const output = node("div", null, "grid gap-2");
  output.setAttribute("role", "status");
  const commentary = node("p");
  commentary.setAttribute("role", "status");
  async function explainPrice() {
    commentary.textContent = "Reviewing the seller offers…";
    try {
      const result = await api("/ai/price-review", { method: "POST", json: {
        productId: product.id
      } });
      commentary.textContent = "AI summary · " + result.text;
    } catch {
      commentary.textContent = "The AI summary is unavailable. The seller offers are shown above.";
    }
  }
  section.append(node("h3", "Is this a fair price?", "font-bold"), output, commentary);
  let loading;
  let commentaryRequested = false;
  const current = listingPrice(product.price);

  async function review() {
    const original = listingPrice(product.original);
    output.replaceChildren();
    if (current) output.append(node("p", `Listing price · ${money.format(current)}`));
    if (original) {
      const reduction = current && current < original
        ? ` (${Math.round((original - current) * 100 / original)}% below that figure)` : "";
      output.append(node("p", `Original price shown by the retailer · ${money.format(original)}${reduction}`));
    }
    const market = node("p", "Checking seller offers…");
    output.append(market);
    try {
      const result = await api("/products/" + encodeURIComponent(product.id) + "/price-check");
      const bars = priceComparisonBars(current, original, result.median);
      if (isLaptop && bars) output.append(bars);
      const source = node("p", `${result.source} · ${result.offers} offers${result.date ? " · " + result.date : ""}`, "spec-hint");
      if (result.median == null) {
        if (result.lowest == null) {
          market.textContent = "No comparable seller prices were found.";
        } else {
          const observed = result.lowest === result.highest ? money.format(result.lowest)
            : `${money.format(result.lowest)}–${money.format(result.highest)}`;
          market.textContent = `Seller price found · ${observed}. There are too few offers to judge a fair price.`;
        }
        output.append(source);
        return result.offers;
      }
      const difference = current == null ? null : (current - result.median) / result.median;
      const verdict = difference == null ? "The listing gives no current price to compare." : Math.abs(difference) <= .1
        ? "Close to what other sellers are asking." : difference < 0
          ? "Lower than what other sellers are typically asking." : "Higher than what other sellers are typically asking.";
      market.textContent = `Typical seller offer · ${money.format(result.median)}. ${verdict}`;
      output.append(source);
      return result.offers;
    } catch (error) {
      market.textContent = error.message;
      return 0;
    }
  }

  async function load(wantsCommentary) {
    loading ??= review();
    const offers = await loading;
    if (wantsCommentary && current && offers > 0 && !commentaryRequested) {
      commentaryRequested = true;
      await explainPrice();
    }
  }

  return { section, load };
}

function select(label, values) {
  const element = node("select", null, "control");
  element.setAttribute("aria-label", label);
  for (const value of values) element.append(node("option", value));
  return element;
}

const catalogSource = { sample: "Sample catalog", catalog: "Local catalog", amazon: "Amazon India" };
const validSorts = ["popular", "deals", "today", "bestsellers", "reviews", "newest"];

async function discoveryShelf(target, sort, status) {
  target.textContent = "Loading listings…";
  try {
    const { products, source } = await api("/products?" + new URLSearchParams({ category: "laptops", sort }));
    if (status) status.textContent = catalogSource[source] || "";
    const sampleNote = source === "sample" && sort !== "popular"
      ? [node("p", sort === "bestsellers" ? "Sample listings ordered by review count." : "Sample review counts.", "shelf-note")] : [];
    target.replaceChildren(...sampleNote, ...(products.length ? products.slice(0, 4).map(product => productCard(product))
      : [node("p", "No listings are currently available.")]));
  } catch (error) {
  const message = error.message === "Failed to fetch"
    ? "Couldn’t reach the listings service."
    : error.message;

  target.replaceChildren(
    node("p", message),
    button("Retry listings", () => discoveryShelf(target, sort, status))
  );
}
}

function searchContext() {
  return new URLSearchParams({
    q: (params.get("q") || "").trim().slice(0, 120),
    category: ["laptops", "phones"].includes(params.get("category")) ? params.get("category") : "all",
    sort: validSorts.includes(params.get("sort")) ? params.get("sort") : "popular"
  });
}
const brands = new Map(
  ["ROG", "Dell", "HP", "Lenovo", "ASUS", "Apple", "Acer"]
    .map(brand => [brand.toLowerCase(), brand])
);

function selectedBrand() {
  return brands.get(params.get("brand")?.toLowerCase());
}

function brandUrl(brand) {
  return "/brandpage/?" + new URLSearchParams({ brand });
}

async function showBrand() {
  const brand = selectedBrand();
  const heading = $("#brandTitle");
  const status = $("#brandStatus");
  const cards = $("#brandCards");
  const more = $("#brandMore");

  if (!brand) {
    status.textContent = "Choose a brand on the homepage.";
    return;
  }

  heading.textContent = `${brand} laptops`;
  document.title = `Demo UI – ${brand} laptops`;

  const seen = new Set();
  const brandWord = new RegExp(`\\b${brand}\\b`, "i");
  let nextPage = 1;

  async function load() {
    more.disabled = true;
    status.textContent = "Loading laptops…";

    try {
      const query = new URLSearchParams({
        q: brand,
        category: "laptops",
        page: nextPage
      });
      const { products, source } = await api("/products?" + query);

      for (const product of products) {
        if (seen.has(product.id)) continue;
        if (!brandWord.test(`${product.brand || ""} ${product.name}`)) continue;

        seen.add(product.id);

        const url = productUrl(product.id, "laptops")
          + "&" + new URLSearchParams({ brand });
        const card = linkTo(url, null, "brand-card");

        card.append(imageFor(product), node("h2", product.name));

        if (product.price) {
          card.append(node("strong", product.price));
        }
        if (product.rating) {
          card.append(node("span", `${product.rating} ★`, "brand-rating"));
        }

        cards.append(card);
      }

      status.textContent = seen.size
        ? catalogSource[source] || ""
        : `No ${brand} laptops found.`;

      nextPage += 1;
      more.textContent = "Load more laptops";
      more.hidden = source !== "amazon" || !products.length || nextPage > 2;
    } catch (error) {
      status.textContent = error.message;
      more.textContent = "Retry listings";
      more.hidden = false;
    } finally {
      more.disabled = false;
    }
  }

  more.addEventListener("click", load);
  await load();
}
function showProductPage() {
  const id = params.get("id");
  const context = searchContext();
  const query = context.get("q");
  input.value = query;
  const brand = selectedBrand();

if (brand) {
  const link = $("#backToResults");
  link.href = brandUrl(brand);
  link.textContent = `Back to ${brand} laptops`;
  link.hidden = false;
} else if (params.has("results")) {
    const link = $("#backToResults");
    link.href = browseUrl(query, context.get("category"), context.get("sort"), true);
    link.hidden = false;
  }
  if (id) showDevice(id, params.get("deviceCategory") || context.get("category"), params.has("suggested"));
  else $("#devicePanel").textContent = "Search for a device or choose a listing from the homepage.";
}

async function showDevices() {
  const context = searchContext();
  const query = context.get("q");
  const sort = context.get("sort");

  function graphicsModels(text) {
    const pattern = /\b(RTX|GTX|RX)\s*[-–]?\s*(\d{3,4})(?:\s*(TI(?:\s*SUPER)?|SUPER|XTX|XT|GRE)\b)?\b/gi;

    return [...String(text).matchAll(pattern)].map(match =>
      match.slice(1).filter(Boolean).join("").replace(/\s/g, "").toUpperCase()
    );
  }

  const requestedGraphics = graphicsModels(query);
  if (requestedGraphics.length && context.get("category") === "all") {
    context.set("category", "laptops");
  }

  const id = params.get("id");
  if (id) {
    location.replace(productUrl(
      id,
      params.get("deviceCategory") || context.get("category"),
      query || params.has("sort") || params.has("browse") ? context : null
    ));
    return;
  }

  input.value = query;

  const status = $("#deviceSearchStatus");
  const matches = $("#matchLinks");
  const more = $("#matchMore");
  let nextPageNumber = 2;
  const maxSearchPages = 5;

  $("#resultsTitle").textContent = query ? `Results for “${query}”` : "Browse devices";
  status.textContent = "Loading listings…";

  const seen = new Set();
  const empty = node("p", requestedGraphics.length
    ? "No listings confirm the requested graphics model."
    : "No matches. Try another brand or model.", "shelf-note");

  function append(products) {
    for (const product of products) {
      if (seen.has(product.id)) continue;

      if (requestedGraphics.length) {
        const graphicsSpecs = Object.entries(product.specs || {})
          .filter(([label]) => /graphics|gpu|video card/i.test(label))
          .map(([, value]) => value);

        const listedGraphics = graphicsModels(
          [product.name, ...graphicsSpecs].join(" ")
        );

        if (!requestedGraphics.some(model => listedGraphics.includes(model))) {
          continue;
        }
      }

      if (user && query && !seen.size) {
        store(recentSearchKey(), listingSummary(product));
      }

      seen.add(product.id);

      const card = linkTo(
        productUrl(product.id, product.category, context),
        null,
        "brand-card"
      );

      card.append(imageFor(product), node("h2", product.name));
      if (product.price) card.append(node("strong", product.price));
      if (product.rating) {
        card.append(node("span", `${product.rating} ★`, "brand-rating"));
      }

      matches.append(card);
    }

    if (seen.size) empty.remove();
    else matches.append(empty);
  }

  try {
    const { products, source } = await api("/products?" + context);
    status.textContent = catalogSource[source] || "";

    if (source === "sample" && ["today", "newest", "bestsellers"].includes(sort)) {
      status.textContent += " · Live filter results are currently unavailable.";
    }

    append(products);

    if (query && !params.has("browse")) {
      void api("/history", { method: "POST", json: { query } })
        .catch(error => toast(error.message));
    }

    more.hidden = source !== "amazon" || !products.length;

    more.addEventListener("click", async () => {
  more.disabled = true;

  try {
    while (nextPageNumber <= maxSearchPages) {
      more.textContent = `Checking page ${nextPageNumber} of ${maxSearchPages}…`;

      const nextPage = new URLSearchParams(context);
      nextPage.set("page", String(nextPageNumber));

      const { products } = await api("/products?" + nextPage);
      if (!products.length) break;

      append(products);
      nextPageNumber += 1;
    }

    more.hidden = true;
  } catch (error) {
    toast(error.message);
    more.textContent = "Retry loading results";
  } finally {
    more.disabled = false;
  }
});
  } catch (error) {
    status.textContent = error.message;
  }
}

function setUser(account) {
  if (account?.id !== user?.id) {
    recentHistoryVersion++;
    recentlyViewed = [];
    const recent = $("#recent");
    if (recent) {
      recent.replaceChildren();
      recent.hidden = true;
    }
    $(".hero-art .latest-search")?.remove();
    $(".hero-art")?.classList.remove("has-search-image");
  }
  if (account?.id !== user?.id) comparison = account ? readComparison(account) : [null, null];
  user = account;
  const loginButton = $("#loginButton");
  if (loginButton) loginButton.textContent = account ? "Profile" : "Sign in";
  updateCompare();
}


function profileEmailIcon() {
  const namespace = "http://www.w3.org/2000/svg";
  const icon = document.createElementNS(namespace, "svg");
  icon.setAttribute("viewBox", "0 0 24 24");
  icon.setAttribute("aria-hidden", "true");
  const outline = document.createElementNS(namespace, "path");
  outline.setAttribute("d", "M3 6h18v12H3z M3 7l9 6 9-6");
  icon.append(outline);
  return icon;
}

function auth() {
  if (!user) {
    location.assign(loginUrl());
    return;
  }
  const initials = user.name.trim().split(/\s+/).slice(0, 2).map(part => Array.from(part)[0]).join("").toLocaleUpperCase();
  const identity = node("div", null, "profile-identity");
  const avatar = node("span", initials || "?", "profile-avatar");
  avatar.setAttribute("aria-hidden", "true");
  identity.append(avatar, node("h3", user.name));
  const email = node("div", null, "profile-email");
  const address = node("div", null, "profile-email-address");
  address.append(node("span", "Email", "profile-email-label"), node("p", user.email));
  email.append(profileEmailIcon(), address, node("span", "Verified", "profile-verified"));
  const controls = node("div", null, "profile-actions");
  controls.append(button("Saved devices", saved), button("View history", showHistory));
  if (user.role === "ADMIN") controls.append(button("Admin dashboard", adminOverview));
  const signOut = button("Sign out", async () => {
    try {
      await api("/auth/logout", { method: "POST", json: {} });
      setUser(null);
      location.replace("/login/");
    } catch (error) { toast(error.message); }
  }, "control profile-signout");
  const profile = node("div", null, "profile-card");
  profile.append(identity, email, controls, signOut);
  open("Your profile", profile);
}

async function adminOverview() {
  const content = node("div", "Loading administration overview…");
  open("Admin dashboard", content);
  try {
    const { accounts, accountCount, devices } = await api("/admin/overview");
    const catalog = node("ul", null, "grid gap-2 my-3");
    const names = { sample: "Sample devices", csv: "CSV devices", "amazon-sync": "Amazon snapshots" };
    for (const [source, count] of Object.entries(devices)) {
      catalog.append(node("li", (names[source] || source) + " · " + count));
    }
    const list = node("ul", null, "grid gap-2 my-3");
    for (const account of accounts) {
      list.append(node("li", account.name + " · " + account.email + " · " + account.role
        + (account.verified ? " · Verified" : " · Unverified")));
    }
    content.replaceChildren(node("h3", "Catalog", "font-bold"), catalog,
      node("h3", "Accounts · " + accountCount, "font-bold"), list);
    if (accounts.length < accountCount) content.append(node("p", "Showing the 50 most recently registered accounts."));
  } catch (error) { content.textContent = error.message; }
}

function historyProductPhoto(product) {
  const frame = node("div", null, "history-photo");
  const unavailable = () => { frame.textContent = "Photo unavailable"; };

  function display(url, onError) {
    const image = node("img", null, "product-image");
    image.alt = "";
    image.loading = "lazy";
    image.addEventListener("error", onError, { once: true });
    image.src = url;
    frame.replaceChildren(image);
  }

  async function loadListingPhoto(previousUrl) {
    frame.textContent = "Loading photo…";
    try {
      const listing = await api("/account/products/" + encodeURIComponent(product.id));
      const url = productImageUrl(listing);
      if (url && url !== previousUrl) display(url, unavailable);
      else unavailable();
    } catch {
      unavailable();
    }
  }

  const savedUrl = productImageUrl(product);
  if (savedUrl) display(savedUrl, () => { void loadListingPhoto(savedUrl); });
  else void loadListingPhoto();
  return frame;
}

async function showHistory() {
  if (!user) return auth();
  const list = node("ul", null, "account-history");
  const status = node("p");
  status.setAttribute("role", "status");
  let offset = 0;
  const more = button("Load more", load);
  more.hidden = true;
  open("Recently viewed", status, list, more);
  await load();

  async function load() {
    more.disabled = true;
    status.textContent = "Loading history…";
    try {
      const items = await api("/history/products?" + new URLSearchParams({ limit: 3, offset }));
      const visible = items.slice(0, 2);
      for (const product of visible) {
        const row = node("li");
        const viewed = new Date(product.lastViewedAt);
        const link = deviceLink(product.id, "", "history-product", product.category);
        link.append(historyProductPhoto(product), node("strong", product.name));
        row.append(link, node("p", `Last viewed ${viewed.toLocaleString("en-IN")}`, "spec-hint"));
        list.append(row);

      }
      offset += visible.length;
      more.hidden = items.length <= 2;
      more.textContent = "Load more";
      status.textContent = offset ? "" : "You haven’t opened any product pages yet.";
    } catch (error) {
      status.textContent = error.message;
      more.hidden = false;
      more.textContent = "Retry";
    } finally {
      more.disabled = false;
    }
  }
}

async function saved() {
  if (!user) return auth();
  const list = node("div", "Loading saved devices…", "grid gap-3");
  open("Saved devices", list);
  try {
    const entries = await loadSavedProducts();
    list.replaceChildren(...entries.map(({ id, product }) => {
      if (product) return productCard(product, true);
      const unavailable = node("div", "Listing " + id + " is unavailable. ");
      unavailable.append(saveProductButton({ id }, () => unavailable.remove()));
      return unavailable;
    }));
    if (!entries.length) list.textContent = "Save a device from a listing or search result to find it here.";
  } catch (error) { list.textContent = error.message; }
}

function identify(file) {
  if (!file) return;
  if (file.size > 5 * 1024 * 1024) return toast("Choose an image up to 5 MB.");
  const notice = node("p", "Selected: " + file.name, "my-3");
  notice.setAttribute("role", "status");
  const send = button("Find laptop", async () => {
    send.disabled = true;
    notice.textContent = "Checking photo…";
    try {
      const form = new FormData();
      form.append("image", file);
      const result = await api("/ai/identify", { method: "POST", form });
      if (!notice.isConnected || !modal.open) return;
      const { identification, query, source, products, productDetails, lookupError } = result;
      const { brand, name, modelNumber, matchStatus } = identification;
      const bestMatch = productDetails || products[0];
      if (user && bestMatch) {
        store(recentSearchKey(), listingSummary(bestMatch));
        refreshRecent();
      }
      if (!query) {
        notice.textContent = "We couldn’t identify the laptop. Try a clear photo of the model label.";
      } else {
        notice.textContent = modelNumber ? "Model number read from photo" : "Name suggested from photo";
      }
      const summary = node("dl", null, "spec-list my-3");
      if (matchStatus !== "unknown") {
        for (const [label, value] of [["Name", name], ["Brand", brand], ["Model number", modelNumber]]) {
          summary.append(node("dt", label), node("dd", value || "Unknown"));
        }
        notice.after(summary);
      }
      const lookupNotice = lookupError ? "Matching listings couldn’t be checked. Try again later." : null;
      const download = button("Download identification JSON", () => {
        const url = URL.createObjectURL(new Blob([JSON.stringify({ ...result, lookupError: lookupNotice }, null, 2) + "\n"], { type: "application/json" }));
        const link = node("a");
        link.href = url;
        link.download = "laptop-identification.json";
        link.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      });
      send.replaceWith(download);
      if (!query) return;
      const matches = node("section", null, "grid gap-2 mt-3");
      if (lookupNotice) matches.append(node("p", lookupNotice));
      if (!lookupError || products.length) {
        const sources = { amazon: "Possible Amazon India matches", catalog: "Possible local catalog matches", sample: "Possible sample catalog matches" };
        matches.append(node("h3", products.length ? sources[source] || "Possible matches" : "No matching listings found", "font-bold"));
        if (products.length) matches.append(node("p", "Check the listing to confirm the exact configuration."));
        if (productDetails) {
          const specs = node("dl", null, "spec-list my-3");
          for (const [label, value] of Object.entries(productDetails.specs || {}).slice(0, 5)) {
            specs.append(node("dt", label), node("dd", value));
          }
          matches.append(node("h3", "Listing with the visible model number", "font-bold"),
            node("p", productDetails.name), specs);
        }
        for (const product of products.slice(0, 3)) {
          const label = product.price ? product.name + " · " + product.price : product.name;
          matches.append(deviceLink(product.id, label, "control", product.category || "laptops"));
        }
      }
      matches.append(linkTo(browseUrl(query, "laptops"), "Search for this laptop"));
      body.append(matches);
    } catch (error) { notice.textContent = error.message; }
    finally { send.disabled = false; }
  });
  const preview = node("img", null, "photo-preview");
  preview.alt = "Selected laptop photo";
  const reader = new FileReader();
  reader.addEventListener("load", () => { preview.src = reader.result; });
  reader.readAsDataURL(file);
  open("Search by photo", preview, notice, node("p", "We’ll look for the laptop’s name or model number in the photo and use it to find matching listings.", "mb-3"), send);
}

$("#searchForm")?.addEventListener("submit", event => {
  event.preventDefault();
  if (input.value.trim()) location.assign(browseUrl(input.value));
  else input.focus();
});
for (const filter of document.querySelectorAll("[data-sort]")) {
  filter.addEventListener("click", () => location.assign(browseUrl("", "laptops", filter.dataset.sort)));
}
document.querySelectorAll("[data-q], [data-brand], [data-cat], [data-reset], [data-device-category]").forEach(control => {
  control.addEventListener("click", () => {
    const categories = { all: "", gaming: "Gaming Laptop", thin: "Thin & Light", business: "Business Laptop" };
    const { q, brand, cat, deviceCategory } = control.dataset;
    if (brand) {
      location.assign(brandUrl(brand));
      return;
  }
    const query = q === "Best Value" ? "" : q ?? brand ?? categories[cat] ?? "";
    location.assign(browseUrl(query, deviceCategory || (q || brand || cat ? "laptops" : "all"),
      q === "Best Value" ? "deals" : "popular"));
  });
});
$("#navSearch")?.addEventListener("click", () => input.focus());
$("#loginButton")?.addEventListener("click", () => auth());
$("#historyButton")?.addEventListener("click", showHistory);
$("#savedButton")?.addEventListener("click", saved);
for (const control of ["#cameraBtn", "#uploadBtn"]) $(control)?.addEventListener("click", () => $("#fileInput").click());
$("#fileInput")?.addEventListener("change", event => {
  identify(event.target.files[0]);
  event.target.value = "";
});
document.addEventListener("change", event => {
  if (event.target.matches("[data-view-select]")) setMode(event.target.value);
});

async function startPage() {
  if (params.has("verify")) {
    location.replace("/login/" + location.search);
    return;
  }
  try {
    setUser(await api("/auth/me"));
  } catch {
    location.replace(loginUrl());
    return;
  }
  $("#top").hidden = false;
  updateCompare();
  if (page === "product") {
    setMode(stored("demo-ui-view", "simple"));
    showProductPage();
  } else if (page === "compare") {
    showComparisonPage();
  } else if (page === "devices") {
    await showDevices();
  } else if (page === "brand") {
    await showBrand();
  } else {
    await Promise.all([
      loadRecentlyViewed(),
      discoveryShelf($("#cards"), "popular", $("#status")),
      discoveryShelf($("#bestSellers"), "bestsellers"),
      discoveryShelf($("#mostReviewed"), "reviews")
    ]);
  }
}

startPage();
