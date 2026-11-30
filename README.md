# Demo UI

Demo UI helps buyers find laptops and phones, understand their specs, and check listed prices. The project builds on the original demo interface and uses LastLap as the reference for Amazon India search, deals, and listing details.

## Run the included build

Install Java 21 and Node.js 22.12 or newer. Extract the ZIP and open a terminal in the folder containing `start.mjs`.

```sh
node start.mjs
```

Open http://127.0.0.1:3000 in your browser. The launcher starts Spring Boot and then the Node proxy. Press Ctrl+C to stop both. Use `PORT` and `API_PORT` if another app uses the defaults (3000 and 8080).

The included build requires no Maven or npm installation. Without provider credentials, you can browse the sample catalog, compare specs, check illustrative prices, and use the account flows. If SMTP is unset, verification links and reset codes appear in the terminal.

To start the services separately, run `java -jar demo-ui.jar --app.origin=http://127.0.0.1:3000` from `api` and `node server.mjs` from `web`.

## Verify email from a phone on the same Wi-Fi

With the laptop and phone on the same Wi-Fi, find the laptop’s Wi-Fi IPv4 address. Stop the app, then launch it with that address. Replace the example below with your laptop’s address.

```sh
WEB_HOST=192.168.1.50 node --env-file=keys.env start.mjs
```

Open the new address on the phone and request a new verification link. Previously sent links keep their original address. For customers on other networks, deploy the app at a reachable HTTPS address and set `APP_ORIGIN` to that address.

## Edit and rebuild

Install Maven 3.9+ in addition to Java and Node.js.

- `api/src/main/java/app/laptops` contains the Spring Boot REST API.
- `api/src/main/resources/sample.json` contains the editable offline catalog. Example configurations, prices, ratings, and seller offers are illustrative.
- `web/index.html`, `web/style.css`, and `web/script.js` contain the interface and browser flows. Tailwind is compiled by Vite.
- `web/server.mjs` serves the static build and proxies REST calls to Spring Boot. Both hosts bind to loopback by default.

For development run `mvn spring-boot:run` from `api` and `npm ci` followed by `npm run dev` from `web`. Open http://127.0.0.1:5173. Build changes with `mvn package` and `npm run build` in the same directories. The updated API jar is written to `api/target/laptop-finder-1.0.0.jar`. The site build goes to `web/dist`.

## PostgreSQL setup

For a new local database, run the setup script from the project root. On a Linux installation using the default local PostgreSQL administrator:

```bash
sudo -u postgres psql -d postgres < api/database/setup-postgresql.sql
```

Enter a password for the `demo_ui_app` database role when prompted. If you connect as a different administrator, use your normal `psql` connection and run the same file once. For an existing database, keep its connection details and skip the new-database script.

Add these entries to `keys.env` beside `start.mjs`:

```dotenv
DB_URL=jdbc:postgresql://127.0.0.1:5432/demo_ui
DB_USER=demo_ui_app
DB_PASSWORD="your_database_password"
```

Start with `node --env-file=keys.env start.mjs`. Spring Boot creates and updates the tables on startup, including accounts, verification and reset codes, saved devices, search history, and account-specific product view history. The app also initialises its device catalog table. Accounts created in a separate H2 database do not carry over automatically.

## Login unit

`web/login.html` and `web/login-page.js` own the sign-in, registration, verification, and password-reset screens. `web/login-theme.js` cycles the illustrated desert through dawn (5–7 a.m.), daylight (7 a.m.–5 p.m.), dusk (5–7 p.m.), and night using local browser time. After sign-in, the login unit navigates to the homepage, or returns to a valid device link requested before login. The home and product bundles reuse the API client and the same backend session.

## Optional environment variables

Set these on the process running Spring Boot and restart it. On Bash and Zsh use `export NAME=value`. In PowerShell use `$env:NAME = "value"`.

| Variable | Purpose |
|---|---|
| RAPIDAPI_HOMEPAGE_KEY | Real-Time Amazon Data key for catalog search and sync. Search alternates between this key and the account key when both are configured. With neither key, search reads the imported or sample catalog. |
| RAPIDAPI_ACCOUNT_KEY | Key for live listing lookups in Saved, photo recovery in Recently viewed, and alternating catalog searches. |
| RAPIDAPI_PRODUCT_KEY | Key for live product details and seller offers. |
| RAPIDAPI_KEY | Optional shared fallback for any of the three RapidAPI variables left unset. |
| GEMINI_API_KEY | Google Gemini key for laptop photo search and optional spec explanations. |
| GEMINI_MODEL | Gemini model override. Default is `gemini-2.5-flash`. Use an image-capable model for photo search. |
| ZAI_API_KEY | Z.AI general API key for optional spec explanations. |
| ZAI_MODEL | Z.AI model override. Default is `glm-4.5-flash`. |
| DB_URL, DB_USER, DB_PASSWORD | Optional PostgreSQL connection, for example `jdbc:postgresql://127.0.0.1:5432/demo_ui`. Create an empty database and give the user permission to initialize its tables. By default the app uses H2 under `api/data`. Existing H2 data is not automatically copied to PostgreSQL. |
| SPRING_MAIL_HOST, SPRING_MAIL_PORT, SPRING_MAIL_USERNAME, SPRING_MAIL_PASSWORD | SMTP connection details for verification and password-reset email. |
| SPRING_MAIL_PROPERTIES_MAIL_SMTP_AUTH, SPRING_MAIL_PROPERTIES_MAIL_SMTP_STARTTLS_ENABLE | Set as required by your SMTP provider. |
| ACCOUNT_MAIL_FROM | Sender address when SMTP is enabled. |
| ACCOUNT_CODE_SECRET | Stable secret of at least 32 characters, required with SMTP. This allows outstanding links and codes to survive a backend restart. |
| SESSION_COOKIE_SECURE | Set to `true` when serving the app through HTTPS. |
| APP_ORIGIN | Browser origin embedded in verification links. Defaults to `http://127.0.0.1:5173`. For the included build use port 3000 as shown above. |

Provider credentials stay on the server. If the RapidAPI key embedded in the original LastLap archive is still active, rotate it. The default no-SMTP mode prints verification links and reset codes for local development.

## Feature behavior

- **Discovery homepage.** Search by Brand shows the original ROG, Dell, HP, Lenovo, and ASUS tiles. Latest Releases includes Best Deals, Today’s Deals, Best Sellers, Most Reviewed, and Newest. Live searches can load a second page. Listing cards show the current price, original price, rating, and minimum seller offer when supplied.
- **Page flow.** Sign in on `/login.html`, browse on the homepage, then open `/product.html?id=…` from a device card or search. Each device has a shareable URL that opens after sign-in. Typed searches open the top match, with a link back to the other results on `/devices.html`.
- **Three view modes.** Simple is the default and shows large controls, one column of listings, and plain-language spec explanations. Intermediate adds the full browsing dashboard, recent activity, and key specifications on cards and in details. Advanced shows denser listings, the full technical specification list, listing descriptions, and budget comparison bars where data exists. Switch modes in the device details page. The selection is remembered and sets the level of built-in and AI explanations.
- **Structured specs and explanations.** The built-in guide works with the structured sample specs. Gemini and Z.AI can use the listing text and any structured fields. Sample RAM and storage comparison bars use other devices in the same category within 30% of the listed price. Imported rows with structured RAM and storage participate in local comparison bars. Live Amazon result bars require an equivalent structured dataset and are omitted when data is unavailable.
- **Battery estimator.** Simple mode can estimate runtime for HS/HX laptops from battery Wh, or mAh and nominal pack voltage, plus a user-selected average CPU load. It uses illustrative processor and system-power bands, not a measured battery benchmark. Missing inputs can be filled from the listing or battery label.
- **Price check.** Enter an asking price or use the listing price. The live check uses the median of at least three distinct new-condition seller offers for the same Amazon India ASIN, reports the source and observation date, and shows insufficient data when a baseline cannot be calculated. The illustrative baseline is labeled. This check describes the available listing offers, not the broader market.
- **Photo search.** Preview a JPEG, PNG, or WebP up to 5 MB. After confirmation, Gemini returns structured identification JSON. Spring Boot reads the model number or name and looks up candidate listings via RapidAPI when configured, or the local/sample catalog otherwise. When exactly one Amazon listing title contains the visible model number, the server also retrieves that listing’s details. Open a candidate to inspect it, or use **Download identification JSON** to save the identification and search results. A catalog candidate does not prove the exact photographed configuration.
- **Accounts.** New passwords use Argon2id. Older BCrypt accounts can still sign in. Verification links expire in 24 hours. Password-reset codes expire in 10 minutes and allow five attempts per code. Resetting a password invalidates existing sessions when they next make an authenticated request.

## Catalog and administration

Use the API directory for these commands. Stop the app first when using the local H2 file so the command can open it. PostgreSQL deployments use the same connection settings for the server and commands.

```sh
cd api
java -jar demo-ui.jar --import-csv examples/catalog.csv
java -jar demo-ui.jar --sync-amazon laptops "ASUS ROG"
```

The CSV example illustrates the supported headers. Keep `external_id` stable to update the same device on re-import. Use `spec_*` headers for arbitrary specifications, and `spec_RAM` and `spec_Storage` with values such as `16 GB` for the comparison bars. Prices use INR without a currency symbol or commas. For a price baseline, enter at least three comparable offers from distinct sellers for the same model and configuration in `offers_inr`, separated by `|`. Provide their source in `price_source` and observation date in `observed_on` (YYYY-MM-DD). The Amazon sync requires RapidAPI and stores listing snapshots. A snapshot without comparable offers shows insufficient price data.

PostgreSQL stores catalog records and their structured specs as JSONB. H2 stores equivalent JSON for easier local setup. The website reads the catalog through REST. The CLI writes catalog records.

To enable the Admin dashboard, register and verify a dedicated administrator account through the login page. Promote it from a trusted shell using the same database configuration as the web app. The following Node command reads `keys.env` without printing the credentials:

```bash
node --env-file=keys.env -e 'require("node:child_process").execFileSync("java", ["-jar", "demo-ui.jar", "--grant-admin", process.argv[1]], {cwd:"api", stdio:"inherit"})' admin@example.com
```

Sign in as that account and open **Admin dashboard** from the account menu. It shows catalog counts by source and recent accounts. Use `--revoke-admin` with the same address to remove access. The PostgreSQL role is for the backend database connection. App-admin privileges belong to the verified Demo UI account. Keep catalog changes in the trusted CLI and use a normal account for everyday browsing.

## API overview

- `GET /api/products` accepts `q`, `category` (laptops, phones, all), `sort`, and `page` (1 or 2).
- `GET /api/products/{id}`, `/api/products/{id}/price-check` (optional `asking` in INR), and `/api/products/{id}/spec-comparison` return listing details and comparisons.
- `POST /api/auth/{register,verify,resend,login,logout,forgot,reset}` handles accounts. `GET /api/auth/me` returns the authenticated account.
- `/api/saved` and `/api/history` use the account session.
- `POST /api/ai/identify` accepts a multipart `image` and returns `identification` (brand, name, modelNumber, matchStatus), `query`, `source`, `products`, optional `productDetails`, and `lookupError`. An unknown image skips the catalog lookup. `POST /api/ai/explain` accepts `productId`, `provider`, and `level`.
- `GET /api/admin/overview` is restricted to verified administrators.
- Before any write request, obtain a session token from `GET /api/auth/csrf` and send it as `X-XSRF-TOKEN` with that session cookie. Requests use JSON where applicable. The upload, saved-device writes, and history deletion also require the `X-Laptop-App: 1` header.

The ZIP is designed for local use. Live provider responses and SMTP delivery require configured accounts and keys. To expose it publicly, configure HTTPS at your deployment gateway, enable secure cookies, set the verification-link origin, and enable real email delivery.
