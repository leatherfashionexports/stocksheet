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
3. Check that the menu next to **Run** and **Debug** says **SETUP_runOnce**, then click **Run**. If Google asks for permission: **Review permissions → your account → Advanced → Go to … → Allow**.
4. **Deploy → Manage deployments → select the web app → pencil (Edit) → Version: New version → Deploy.**
   Check that it says *Execute as: Me* and *Who has access: Anyone*. The link stays the same as before.
5. Lines 17 and 18 (`APP_URL` and `SCANNER_URL`) are already filled in with your two addresses. There is nothing to type.
   If you ever need the first one again: **Deploy → Manage deployments**, the link under **Web app** that ends in `/exec`. Not the one under **Library**.

---

## 2. Put the scanner online (about 10 minutes, once, free)

GitHub Pages gives the scanner its own `https://` address. All of this can be done on the phone in Chrome.

Your repository is **stocksheet**, GitHub Pages is already on, and the scanner's address is:
`https://leatherfashionexports.github.io/stocksheet/`

1. All four files must be in the repository with exactly these names: `index.html`, `manifest.webmanifest`, `sw.js`, `icon-512.png`.
   To add one: open the repository → **Add file → Upload files** → choose the file → **Commit changes**.
2. Wait 1–2 minutes, then open the address above. You should see the Stock In screen, not "404".
3. The script you received already has this address on **line 18**, the `SCANNER_URL` line. There is nothing to type there.
4. Deploy a new version (step 1.4), then run **SETUP_runOnce**. The log at the bottom shows a **TEAM LINK**. That one link is all your team needs.

**Don't upload `StockSync.gs` to GitHub once your `/exec` link is in it.** The repository is public, and anyone with that link could add stock.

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
| The scanner's address shows **404** | `index.html` is missing from the GitHub repository, or has another name such as `index (1).html`. Upload it again with the exact name |
| No **Install** / **Add to Home screen** in Chrome's menu | It's now called **Install and create shortcut**. Check you're in Chrome itself (not inside WhatsApp, not an Incognito tab), or use the app's own **Add Stock In to the home screen** button |
| The camera is blocked | The app opens **How to allow the camera** with the steps. In short: the icon left of the address → **Permissions → Camera → Allow** |
| Still blocked after that | Chrome itself may be blocked: phone **Settings → Apps → Chrome → Permissions → Camera → Allow** |
| The installed app's camera is blocked | Chrome **⋮ → Settings → Site settings → Camera →** your scanner address **→ Allow** |
| "Can't reach the stock sheet" | Internet works but the sheet link doesn't answer. Check the deployment is *Anyone*, then send the team link again |
| "Log could not be written" | Run **SETUP_runOnce** |
| Changed a setting at the top of the script | Save, then **Deploy → Manage deployments → pencil → New version → Deploy** |
