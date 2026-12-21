# Run it on your own computer

You don't need Cloudflare to use or test the app.

## 1. The app only (one device)

```sh
npm install
npm run dev
```

Open http://localhost:5173. Everything is saved in your browser (IndexedDB) on every keystroke. The status at the bottom of the sidebar says **On this device only**.

## 2. With sync (several browsers, phone and computer on the same Wi-Fi)

Start the sync server:

```sh
npm run local -w apps/api
# Sync server on http://localhost:8787  (data in apps/api/.local)
```

In the app, open **⚙ Sync and data** (bottom of the sidebar), set the address to `http://localhost:8787`, press **Test**, then **Save**.

- To reach it from a phone, use your computer's network address (for example `http://192.168.1.20:8787`) and start the server with that origin allowed:
  `ALLOWED_ORIGINS=http://192.168.1.20:5173 npm run local -w apps/api` and run the app with `npm run dev -- --host`.
- To require a token: `SYNC_TOKEN=some-long-secret npm run local -w apps/api`, and put the same token in the app.

The server keeps its data in `apps/api/.local/` (a SQLite file and a folder of uploaded files).

## 3. A production build

```sh
npm run build                 # apps/web/dist (the PWA)
npx vite preview --port 4173  # run inside apps/web
```

## 4. Desktop app from source

Needs Rust (https://rustup.rs). On Linux also the WebKitGTK packages listed in the Tauri docs.

```sh
npm run desktop:dev      # opens the desktop app against the dev server
npm run desktop:build    # builds an installer for this computer
```

## 5. Android from source

Needs Android Studio (Java 21, Android SDK).

```sh
npm run android          # builds the app bundle into the Android project
npm run open -w apps/android   # opens it in Android Studio; press Run
```
