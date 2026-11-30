import { requestApi as api } from "../shared/session-api.js";

const accountPage = document.querySelector("#accountPage");
const title = document.querySelector("#accountPageTitle");
const params = new URLSearchParams(location.search);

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

function open(heading, ...children) {
  title.textContent = heading;
  accountPage.replaceChildren(...children);
}

function afterSignIn() {
  const next = params.get("next");
  const allowed = /^\/(?:homepage\/devices\.html|brandpage\/|compare\/|productinfopage\/|devices\.html|product\.html)(?:\?|$)/;

  location.replace(next && allowed.test(next) ? next : "/homepage/");
}

function auth(register = false) {
  const form = node("form", null, "grid gap-3");
  const fields = register ? [["name", "Name", "text", "name"]] : [];
  fields.push(["email", "Email", "email", "email"], ["password", "Password", "password", register ? "new-password" : "current-password"]);
  for (const [name, label, type, autocomplete] of fields) {
    const field = node("input", null, "control block w-full");
    Object.assign(field, { name, type, autocomplete, required: true, maxLength: name === "name" ? 80 : 254 });
    if (register && name === "password") field.minLength = 8;
    field.id = "login-" + name;
    const container = node("div", null, "login-field");
    const fieldLabel = node("label", label);
    fieldLabel.htmlFor = field.id;
    container.append(fieldLabel, field);
    if (type === "password") {
      const toggle = button("Show", () => {
        const visible = field.type === "text";
        field.type = visible ? "password" : "text";
        toggle.textContent = visible ? "Show" : "Hide";
        toggle.setAttribute("aria-label", visible ? "Show password" : "Hide password");
      }, "password-toggle");
      toggle.setAttribute("aria-label", "Show password");
      container.classList.add("password-field");
      container.append(toggle);
    }
    form.append(container);
  }
  const notice = node("p", "", "result-note");
  notice.setAttribute("role", "status");
  const submit = node("button", register ? "Create account" : "Sign in", "control");
  submit.type = "submit";
  if (!register) {
    const recoveryLinks = node("div", null, "login-recovery");
    recoveryLinks.append(button("Resend verification link", () => recovery("resend"), "login-text-button"),
      button("Forgot password?", () => recovery("forgot"), "login-text-button"));
    form.append(recoveryLinks);
  }
  form.append(notice, submit);
  const signup = node("p", register ? "Already have an account?" : "Don’t have an account?", "login-switch");
  signup.append(" ", button(register ? "Use an existing account" : "Create an account", () => auth(!register), "login-text-button"));
  form.append(signup);
  form.addEventListener("submit", async event => {
    event.preventDefault();
    submit.disabled = true;
    const credentials = Object.fromEntries(new FormData(form));
    try {
      const result = await api("/auth/" + (register ? "register" : "login"), {
        method: "POST", json: credentials
      });
      if (register) {
        if (form.isConnected) verificationMessage(credentials.email, result.message);
      } else {
        if (form.isConnected) afterSignIn();
      }
    } catch (error) {
      if (!register && form.isConnected && error.status === 403 && error.message.startsWith("Verify your email before signing in.")) {
        verificationMessage(credentials.email, error.message);
      } else {
        notice.textContent = error.message;
      }
    } finally { submit.disabled = false; }
  });
  open(register ? "Create account" : "Welcome back", form);
}

function verificationMessage(email, message) {
  const controls = node("div", null, "grid gap-2");
  controls.append(button("Resend verification link", () => recovery("resend", email)),
    button("Go to sign in", () => auth()));
  open("Verify your email", node("p", email, "mb-3 font-bold"), node("p", message, "mb-3"), controls);
}

function accountMessage(title, message) {
  open(title, node("p", message, "mb-3"), button("Go to sign in", () => auth()));
}

function recovery(step, email = "") {
  const form = node("form", null, "grid gap-3");
  const reset = step === "reset";
  const resend = step === "resend";
  const title = resend ? "Resend verification link" : reset ? "Enter your reset code" : "Forgot password";
  const fields = [["email", "Email", "email", "email"]];
  if (reset) fields.push(["code", "Six-digit reset code", "text", "one-time-code"], ["password", "New password", "password", "new-password"]);
  for (const [name, label, type, autocomplete] of fields) {
    const field = node("input", null, "control block w-full");
    Object.assign(field, { name, type, autocomplete, required: true });
    if (name === "email") field.value = email;
    if (name === "password") field.minLength = 8;
    if (name === "code") Object.assign(field, { maxLength: 6, inputMode: "numeric", pattern: "[0-9]{6}" });
    const container = node("label", label);
    container.append(field);
    form.append(container);
  }
  const notice = node("p", "", "result-note");
  notice.setAttribute("role", "status");
  const submit = node("button", reset ? "Update password" : resend ? "Send verification link" : "Send reset code", "control");
  submit.type = "submit";
  form.append(notice, submit, button("Go to sign in", () => auth()));
  form.addEventListener("submit", async event => {
    event.preventDefault();
    submit.disabled = true;
    const json = Object.fromEntries(new FormData(form));
    try {
      const result = await api("/auth/" + step, { method: "POST", json });
      if (!form.isConnected) return;
      if (step === "forgot") {
        recovery("reset", json.email);
        accountPage.prepend(node("p", result.message, "mb-3"));
      } else {
        accountMessage(title, result.message);
      }
    } catch (error) { notice.textContent = error.message; }
    finally { submit.disabled = false; }
  });
  open(title, form);
}

async function verifyFromLink() {
  const params = new URLSearchParams(location.search);
  if (!params.has("verify")) return;
  history.replaceState(null, "", location.pathname + location.hash);
  const notice = node("p", "Verifying email…", "mb-3");
  open("Verify your email", notice, button("Go to sign in", () => auth()));
  try {
    const result = await api("/auth/verify", {
      method: "POST", json: { code: params.get("verify"), email: params.get("email") }
    });
    notice.textContent = result.message;
  } catch (error) { notice.textContent = error.message; }
}

if (params.has("verify")) verifyFromLink();
else {
  auth();
  api("/auth/me").then(afterSignIn).catch(() => {});
}
