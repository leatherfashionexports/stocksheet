# LFE Stock In — version 2.1

Two parts:

- **`StockSync.gs`**: the script inside your stock sheet. It saves every scan, keeps the log and makes the daily backup.
- **The scanner website**: four files (`index.html`, `manifest.webmanifest`, `sw.js`, `icon-512.png`). Phones scan with these.

**Why a website:** since February 2026 Google blocks the camera inside Apps Script pages. Google's advice is to run the camera part on its own web address. On that address Chrome asks for the camera normally, and the scanner installs like an app.

It works with the new stickers: the box sticker with QR + barcode, the barcode-only box sticker, and the sole sticker.

---

## 1. Install the script (about 10 minutes, once)

1. Open the stock sheet **STOCK (OMS)** → **Extensions → Apps Script**.
2. Click the script file. Select everything (Ctrl+A), delete it, paste the whole new `StockSync.gs`, then **Save**.
3. Pick **SETUP_runOnce** in the function menu → **Run**. If Google asks for permission: **Review permissions → your account → Advanced → Go to … → Allow**.
4. **Deploy → Manage deployments → select the web app → pencil (Edit) → Version: New version → Deploy.**
   Check that it says *Execute as: Me* and *Who has access: Anyone*. The link stays the same as before.
5. Copy the **web app link** (it ends in `/exec`). Paste it between the quotes on the `APP_URL` line near the top, then **Save**.

---

## 2. Put the scanner online (about 10 minutes, once, free)

GitHub Pages gives the scanner its own `https://` address. All of this can be done on the phone in Chrome.

1. Go to **github.com** and sign up (free), or sign in.
2. Tap **+** → **New repository**. Name it `stock-in`, choose **Public**, then tap **Create repository**.
3. Tap **uploading an existing file**. Choose the four files (`index.html`, `manifest.webmanifest`, `sw.js`, `icon-512.png`), then tap **Commit changes**.
4. Open **Settings → Pages**. Under *Branch*, choose **main** and **/ (root)**, then tap **Save**.
   If you can't see Settings on the phone, turn on Chrome **⋮ → Desktop site**.
5. Wait 1–2 minutes. The address appears at the top of the Pages screen, for example `https://yourname.github.io/stock-in/`.
6. Paste that address on the `SCANNER_URL` line in the script, then **Save**.
7. Deploy a new version again (step 1.4), then run **SETUP_runOnce**.
8. The log at the bottom now shows a **TEAM LINK**. That one link is all your team needs.

Nothing private is on GitHub. The team link carries the sheet link after a `#`, and browsers never send that part to any website.

---

## 3. On each phone (2 minutes)

1. Send the **team link** on WhatsApp and open it in **Chrome**.
   If it opens inside WhatsApp, tap **⋮ → Open in Chrome** first.
2. Tap your name: **Atul, Krishna, Nitin or Saurabh**.
3. Tap **Start scanning**. When Chrome asks for the camera, tap **Allow**.
4. Tap the **Add Stock In to the home screen** button in the app, then tap **Install**.
   If that button doesn't show, use Chrome **⋮ → Install and create shortcut**. That is the new name of "Add to Home screen" (from Chrome 150, July 2026). Older Chrome calls it *Add to Home screen* or *Install app*.
5. From then on, open **Stock In** from the home screen. It opens even with no internet, and the scans wait until the internet is back.

**On a computer:** open the same team link in Chrome.

---

## 4. Daily use

- Open Stock In. Your name is remembered. Tap **Start scanning**.
- **Fill the box with the sticker.** A beep and a green flash mean it's counted. "saved ✓" means the sheet has it.
  Stickers with a QR code read from further away. The barcode-only sticker needs the phone closer (about a hand's width).
- **One label, many pairs:** set **Qty** (for example 12), then scan once. Qty goes back to 1 after every scan.
- **No label?** Tap **Search / type**, type the article, then tap the size.
- **Mistake?** Tap **Undo** twice on that line.
- **Team today** shows each person's pairs for today.
- **Bluetooth scanner:** just scan. Nothing needs to be tapped first.

**Colours:** green means saved. Amber means on its way. Red means refused, with the reason shown.

---

## 5. What the app can change

It changes **only the size cell of the scanned article**. Never article names, TOTAL, photos, your notes or STATUS columns, the header row, the Total row, or the tabs. Before every write it reads that tab again and checks that it has the right cell.

**New articles:** add the row in the sheet and scan straight away.

---

## 6. Where things are kept

- **Log:** folder **LFE Stock-In Logs**, next to the stock sheet. There is one file per month: time, name, SKU, cell, before → after, and the phone.
- **Backups:** folder **LFE Stock Backups**. A full copy is made every morning at 06:00, and the last 14 are kept.

---

## 7. Good to know

- **Names, no PIN.** Anyone who has the team link can stock in under any of the four names, so share it only with your team.
- **Scan the box sticker only, not the sole stickers.** Both shoes carry the same code as the box, so scanning the soles counts the pair twice.
- **Your daily stock-out.** If it writes whole numbers back into the sheet, run it when nobody is scanning.
- **Article 1001** in WOMEN SNEAKERS is on 10 rows. Scans of it are refused until each row has its own name.
- **Changing the app later:** upload the new `index.html` to the same GitHub repository. Phones pick it up the next time they open it with internet.

---

## 8. If something goes wrong

| You see | Do this |
|---|---|
| No **Install** / **Add to Home screen** in Chrome's menu | It's now called **Install and create shortcut**. Check you're in Chrome itself (not inside WhatsApp, not an Incognito tab), or use the app's own **Add Stock In to the home screen** button |
| The camera is blocked | The app opens **How to allow the camera** with the steps. In short: the icon left of the address → **Permissions → Camera → Allow** |
| Still blocked after that | Chrome itself may be blocked: phone **Settings → Apps → Chrome → Permissions → Camera → Allow** |
| The installed app's camera is blocked | Chrome **⋮ → Settings → Site settings → Camera →** your scanner address **→ Allow** |
| "Can't reach the stock sheet" | Internet works but the sheet link doesn't answer. Check the deployment is *Anyone*, then send the team link again |
| "Log could not be written" | Run **SETUP_runOnce** |
| Changed a setting at the top of the script | Save, then **Deploy → Manage deployments → pencil → New version → Deploy** |
