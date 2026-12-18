# පුණ්‍යානුමෝදනා Web App — iPhone / Apple

මෙය `web app/` ෆෝල්ඩරයේ ඇති **static web app** එකයි. Android app එක වෙනස් නොකර, එකම පුණ්‍යානුමෝදනා පත සාදන පහසුකම iPhone, iPad සහ ඕනෑම නවීන browser එකකට ලබා දෙයි.

- Backend එකක් නැත; database එකක් නැත; analytics නැත.
- දායකයාගේ නම, දායකත්වය හෝ template එක **server එකට upload නොවේ**.
- සියලු rendering, PDF සෑදීම, activation සහ storage උපාංගය තුළම සිදුවේ.
- App එක first load එකෙන් පසු **offline** ලෙසද වැඩ කරයි.

## Hosting කරන ආකාරය

1. `web app/` ෆෝල්ඩරයේ **ඇතුළත** ඇති ගොනු (index.html, css/, js/, assets/, icons/, manifest.webmanifest, sw.js) static host එකකට upload කරන්න.
2. HTTPS ලිපිනයක් භාවිත කරන්න. `https://` හෝ `http://localhost` වලින් පමණක් service worker, install සහ Web Crypto ක්‍රියා කරයි.
3. `index.html` එක host root එකේ තිබිය යුතුය. උදා: `https://example.com/` හෝ `https://example.com/punyanumodana/`.
4. `sw.js`, `manifest.webmanifest` සහ `assets/template.png` එකම site එකේ එකම path යටතේ තිබිය යුතුය.

### පහසු hosting විකල්ප

- **Netlify / Cloudflare Pages:** publish directory එක `web app` ලෙස දෙන්න. HTTPS ස්වයංක්‍රීයයි.
- **GitHub Pages:** `web app/` අන්තර්ගතය `gh-pages` branch එකේ root එකට දමන්න. Repository එක private නම් GitHub Pages සඳහා plan එකක් අවශ්‍ය විය හැක.
- **ඕනෑම static host:** Apache/Nginx වැනි host එකකට ගොනු copy කරන්න.

**වැදගත්:** මුළු repository එක public host එකකට හෝ public GitHub repository එකකට දාන්න එපා. Repository එකේ Admin private key සහ signing keystore ඇත. Public කළ යුත්තේ `web app/` ෆෝල්ඩරයේ අන්තර්ගතය පමණි; එහි ඇත්තේ public key එක පමණි.

### MIME types

Host එක මේ ගොනු වර්ග නිවැරදිව ලබා දිය යුතුය:

```text
.html        text/html; charset=utf-8
.js          text/javascript; charset=utf-8
.css         text/css; charset=utf-8
.webmanifest application/manifest+json; charset=utf-8
.png         image/png
.ttf         font/ttf
.svg         image/svg+xml
```

Netlify හෝ Cloudflare වැනි hosts සාමාන්‍යයෙන් මේවා ස්වයංක්‍රීයව හඳුනාගනී. `.webmanifest` එක `text/plain` ලෙස ලැබෙන්නේ නම් host එකේ headers setting එකකින් `application/manifest+json` ලෙස සකසන්න.

## පළමු වරට විවෘත කිරීම

1. Host කළ HTTPS ලිපිනය iPhone හි **Safari** යෙදුමෙන් විවෘත කරන්න.
2. Safari Share → **Add to Home Screen** මගින් app එක Home Screen එකට එකතු කරන්න. (වඩාත්ම විශ්වාසදායක ක්‍රමය මෙයයි.)
3. Home Screen එකේ අයිකනයෙන් app එක විවෘත කර, Request Key එක copy කර Admin app එකට යවන්න.
4. Admin app එකෙන් ලැබෙන Approve Key එක paste කර **Activate** කරන්න. සාර්ථක වූ පසු install/transfer තොරතුරු popup එක පෙන්වයි.

Safari තුළම activate කර පසුව install කිරීමත් කළ හැක; එවිට iOS 17.2+ හි cookie handoff එක හෝ **Transfer code** එක භාවිත කරන්න. Activation එක එක් වරක් පමණි. ඉන් පසු app එක විවෘත කරන සෑම විටම approval එක locally verify වී සෘජුවම පත් සෑදීමේ තිරය විවෘත වේ.

## iPhone Home Screen එකට එකතු කිරීම

Apple, වෙබ් අඩවියකට ස්වයංක්‍රීයව app එකක් install කිරීමට Safari තුළ ඉඩ නොදේ. එබැවින් පහත පියවර අවශ්‍යයි:

1. Safari එකේ app එක විවෘත කරන්න.
2. පහළ toolbar එකේ **Share** අයිකනය ඔබන්න.
3. පහළට scroll කර **Add to Home Screen** තෝරන්න.
4. ඉහළ දකුණේ **Add** ඔබන්න.
5. Home Screen එකේ පුණ්‍යානුමෝදනා අයිකනයෙන් app එක විවෘත කරන්න.

App එකේ ඇති **Install App / Install (iOS)** බොත්තම මේ පියවර පෙන්වයි. එය Apple ගේ restriction එක මඟ හරවන්නේ නැත; නිවැරදි මාර්ගය පෙන්වයි.

### Safari → Home Screen activation handoff

iPhone Home Screen web apps, Safari ගේ storage එකෙන් **වෙන්ව** පවතී (Apple ගේ WebKit storage isolation). එබැවින් approval එක රැගෙන යාමට app එකේ transfer bridge එකක් ඇත:

- Safari එකේ activate කළ විට approval එක URL fragment එකේ, `pnm_transfer` cookie එකේ (දින 7ක්) සහ durable `pnm_activation` cookie/IndexedDB backup එකේ තබයි.
- iOS 17.2+ හි Home Screen app එක සාදන විට cookies copy වේ; installed app එක එය verify කර storage එකට සුරකියි.
- Cookie එක copy නොවන පැරණි iOS අනුවාදයක, හෝ Safari එකේ activate කර පසුව වෙනත් Home Screen install එකක් සාදන විට, installed app එක **Transfer code** එකකින් restore කළ හැක. Success හෝ Install තිරයේ ඇති Transfer code එක copy කර, installed app එකේ activation තිරයේ **Transfer code** කොටුවට paste කර **ප්‍රතිස්ථාපනය** ඔබන්න. එය දැනටමත් ලබාගත් activation එකම රැගෙන යාමකි; Admin ට නැවත යැවීමක් හෝ අලුත් approval එකක් අවශ්‍ය නැත.
- **වඩාත්ම විශ්වාසදායක ක්‍රමය:** පළමුව Safari එකෙන් Home Screen එකට එකතු කර, පසුව installed app එක තුළ activate කරන්න. එවිට storage isolation එක ගැටලුවක් නොවේ.
- Transfer code එක `PNMT1.` prefix එක සහිතව request key සහ approval එක රැගෙන යයි. එය approval එකක් මෙන් රහසිගතව තබාගන්න; අවශ්‍ය නැති කෙනෙකුට යවන්න එපා.

එකම ලිපිනයෙන් Home Screen එකට දෙවන වරක් එකතු කිරීම තවත් වෙන්වූ app එකක් සාදයි; එය නැවත activation ඉල්ලා සිටිය හැක.

## Android / Chrome

- Chrome හෝ Edge හි **Install App** prompt එක ලැබෙන විට එය භාවිත කරන්න.
- Prompt එක නොපෙනෙන්නේ නම් browser menu → **Install app** හෝ **Add to Home screen** තෝරන්න.
- Android install කළ PWA එක සහ browser tab එක එකම origin storage බෙදාගනී; එබැවින් approval එක දෙවන වරක් අවශ්‍ය නැත.

## Activation විස්තර

- **Request Key:** `PNM-XXXXX-XXXXX-XXXXX-XXXXX`. එය උපාංගයේ පළමු වරට සාදනු ලබන අහඹු key එකකි.
- **Approve Key:** `PNMA1.` යන prefix එක සහිත ECDSA P-256 signature එකකි. එය Admin app එකේ private key එකෙන් සාදයි.
- Web app එකේ ඇත්තේ **public key** එක පමණි. Private key එක web app එකට හෝ browser එකට කිසිසේත් එන්නේ නැත.
- සෑම app launch එකකදීම stored approval එක cryptographic ලෙස verify වේ. වැරදි හෝ වෙනස් කළ approval එකක් පිළිගන්නේ නැත.
- Activation එක `localStorage` තුළ සුරැකෙන අතර, iOS Safari/storage eviction අවදානම අඩු කිරීමටම first-party `pnm_activation` cookie එකකද IndexedDB backup එකකද තහවුරු කළ පිටපතක් තබයි. App launch එකේදී මෙම පිටපත් නැවත cryptographic ලෙස verify කරයි. Browser site data clear කිරීම, private browsing, හෝ වෙනත් උපාංගයකට මාරු වීම නිසා ඒ සියල්ල නැති විය හැක; කලින් සුරකින ලද **Transfer code** එකක් ඇත්නම් එයින් restore කරගන්න, නැත්නම් නැවත approve කරගැනීමට සිදු වේ.

## Offline සහ update

- පළමු load එකේදී app shell එක, template එක සහ Sinhala font එක service worker cache එකට යයි.
- ඉන් පසු internet නැතිව app එක විවෘත කර පත් සෑදිය හැක.
- Update එකක් නිකුත් කරන විට `sw.js` තුළ `CACHE_NAME` එක වැඩි කරන්න. නැත්නම් browser එක පැරණි cached files පෙන්වයි.
- Update එකක් පසු පැරණි page එකක් service worker එකේ control යටතේ තිබේ නම් එය එක් වරක් ස්වයංක්‍රීයව reload වේ. එසේ නොවුණහොත් app එක දෙවරක් විවෘත කිරීමෙන් අලුත් version එක සක්‍රීය වේ.

## OpenAI පත සහ placeholder එක

> **v3 – ChatGPT app හරහා පත සාදන ක්‍රමය.** Puter API සහ Golden template විකල්ප ඉවත් කර ඇත.
>
> 1. **ChatGPT app එකට යවන්න** – app එක prompt එක (`js/imagegen.js`) copy කර, Web Share API හරහා reference පත (`assets/golden-style-ref.jpg`) සහ ඔබේ ඡායාරූප prompt එක සමඟ share sheet එකට යවයි. එහි **ChatGPT** තෝරන්න. (Web page එකකට වෙනත් app එකක් නිහඬව පාලනය කළ නොහැකි බැවින් share sheet එකේ එක tap එකක් අවශ්‍යයි.)
> 2. ChatGPT පත සාදා ඉවර වූ පසු:
>    - **Android (install කළ PWA):** image එක **Share → පුණ්‍යානුමෝදනා** – manifest `share_target` (`sw.js`) මගින් පත ස්වයංක්‍රීයව ඇතුළත් වේ.
>    - **iPhone / අනෙක්:** image එක **Copy** කර app එකට ආපසු එන්න (clipboard එක ස්වයංක්‍රීයව කියවයි; අවසර ඉල්ලුවොත් "Clipboard එකෙන් ගන්න") හෝ **Save** කර "Gallery එකෙන් තෝරන්න".
> 3. පත ඇතුළත් වූ පසු title (1–3) එක තෝරා පතට ඇදගෙන ගොස් ලොකු/කුඩා කරන්න; ඉන්පසු සුපුරුදු පියවර.

පත සාදන්නේ app එක තුළින්මය: **Puter.js** හරහා **OpenAI ගේ image model** එකට reference ඡායාරූපය (හෝ ඡායාරූප දෙක) සහ `js/imagegen.js` තුළ ඇති prompt එක යවා, සාදාගත් 3:4 පත ස්වයංක්‍රීයව පෙරදසුනට එකතු වේ. App එකේ API key එකක් තබා නැත; login flow එක Puter.js ම සකසයි.

1. **ඡායාරූප (අවම වශයෙන් එකක් අවශ්‍යයි; දෙකම දිය හැක):**
   - **Ref 1** · දායකයාගේ ඡායාරූපය
   - **Ref 2** · පින්කමට හෝ ඉදිකිරීමට අදාළ ඡායාරූපය (අවශ්‍ය නම් පමණි)
2. **`AI එකෙන් පත සාදන්න`** ඔබන විට, SDK එක (js.puter.com) පළමු වරට load වී, එක් ඡායාරූපයක් (හෝ දෙකක්) සමඟ එයට ගැලපෙන prompt එක OpenAI එකට යයි.
   - **Model එක:** `gpt-image-2.6-flare` (වේගවත්, default), `gpt-image-2.6-sunburst` (වඩාත් සියුම් විස්තර / layout නිවැරදි), හෝ `gpt-image-2`. තேரීම පත සාදන කොටුවේ dropdown එකේ සුරැකේ.
   - **Quality:** පළමුව `xhigh` (print ගුණය). Model එක එය පිළිනොගත්තොත් `max` → `high` ලෙස ස්වයංක්‍රීයව අඩු වේ.
   - Prompt එක, ඡායාරූප ද, සබැඳිය යන්නේ Puter/OpenAI වෙත පමණි; app එකේ server එකක් නැත.
   - අසාර්ථක වුණේ නම් (limit, network, moderation) Sinhala පණිවිඩයක් පෙන්වයි. එවිට වෙනත් model එකක් උත්සාහ කරන්න.
   - අවශ්‍ය නම් සාදාගත් පත **රූපය paste** / **රූපය upload** මගින්ද එකතු කළ හැක.
3. **පුණ්‍යානුමෝදනා title එක:** `title1` / `title2` / `title3` අතරින් කැමති එකක් පත මතට **ඇදගෙන දාන්න** (මුල් පතට ඇදගෙන දැමීමත් හැක). ඉන් පසු:
   - title එක **drag** කර තැන තීරණය කරන්න (එය පතේ එකම එක title එකක් පමණි — දෙවරක් ඇඳේ නැත).
   - **කොනේ ඇති රවුම් grip** එකෙන් හෝ පතේ පහළ ඇති **slider** (−/+ ඇතුළුව) එකෙන් විශාලත්වය 15%–125% අතර සකසන්න.
   - **↺ / ↻** වලින් කරකවා, **Reset** වලින් මුල් තැනට ගන්න.
5. **මාතෘකාව:** දායකයාගේ නමට උඩින් ඇති කොටුවේ පින්කම / ඉදිකිරීමේ මාතෘකාව ලියන්න. එය පතේ හිස් තැනේ උඩින්, **මැදට වන්නට මාතෘකාවක් ලෙස** යෙදේ; දිග වැඩිනම් සුදුසු පේළි කිහිපයකට කැඩේ.
6. දායකයාගේ නම හා දායකත්වය ලියා **පුණ්‍යානුමෝදනා ඡේදය සාදන්න** ඔබන විට, පතේ ඇති **හිස් placeholder එක හඳුනාගෙන** එහි මාතෘකාවට පහළින් පුණ්‍යානුමෝදනා ඡේදය ලියැවේ.

### placeholder එක හඳුනාගැනීම (`js/detect.js`)

- පත කුඩා resolution එකකට අඳිනු ලැබ **ivory / cream** පික්සෙල් විතරක් සටහන් වේ.
- ඉන් පසු largest all-pale rectangle එක histogram sweep එකකින් නිවැරදිව මනිනු ලැබේ (ornaments, frames නිසා හිස් තැන වැරදියට මනින්නේ නැත).
- හිස් තැනේ අකුරු හෝ ලාංඡන තිබේ නම් එය පිළිගන්නේ නැත.
- පතක් panels කිහිපයක grid එකක් නම්, ඡේදය මධ්‍යයේ තබනු ලැබේ. හිස් තැන වැඩියෙන් පටු banner එකක් නම්, ඡේදය සුදුසු පමණින් කුඩා කර, නොහැකි නම් roomiest panel එකට මාරු වේ.
- පෙළේ වර්ණය (තද දුඹුරු / ලා) තීරණය වන්නේ ඇඳීමට පෙර එම තැනේ පැහැයෙනි.

### OpenAI image generation (`js/puter.js`, `js/imagegen.js`)

- `js/puter.js` — Puter.js SDK එක **අවශ්‍ය වූ විට පමණක්** `https://js.puter.com/v2/` වලින් load කරයි (රූප සාදන පළමු අවස්ථාවේදී). SDK එක service worker එකේ cache වෙන්නේ නැත, එබැවින් එය සැමවිටම අලුත්ම අනුවාදයයි.
- `js/imagegen.js` — `puter.ai.txt2img({ prompt, model, quality, ratio: { w: 3, h: 4 }, input_images: [ref1, ref2?] })` අමතයි. `input_images` ලෙස යන්නේ **එකතු කර ඇති ඡායාරූප පමණි** (අවම වශයෙන් එකක්; Ref 1 = දායකයා, Ref 2 = පිංකම — දෙකම දුන්නොත් දෙකම යයි).
- Model id එකේ `openai:` prefix එකෙන් එය OpenAI වෙත යවනු ලැබේ. ඡායාරූප 2ක් දුන්නොත් `BASE_PROMPT` (මුල් prompt එක නොවෙනස්ව), එකක් දුන්නොත් `SINGLE_REF_PROMPT` යයි; දෙකම prompt copy/upload/flow එකට යයි.
- දෝෂ: `moderation_flagged`, `upstream_failed`, `insufficient_funds` වැනි codes Sinhala පණිවිඩ බවට පත් වේ.
- අවසන් පත **PNG**, **PDF (A4)**, **Print** හෝ **WhatsApp / share** මගින් බෙදාගැනීම දක්වාම උපාංගය තුළම සිදුවේ.

**වැදගත් — offline:** image model එකට internet අවශ්‍යයි. App shell එක offline ලෙස load වුණත්, පත සාදන්නට internet සහ Puter.js SDK එක අවශ්‍යයි. කලින් සාදාගත් පතක් සුරැකී තිබේ නම් එයින් PNG/PDF සෑදීම offline වේ.

## පත සෑදීම, PNG, PDF, print, share

- Template එක තෝරන්න, දායකයාගේ නම හා දායකත්වය ලියන්න, පිරිමි/ගැහැණු තෝරන්න.
- අවශ්‍ය නම් අමතර පණිවිඩයක් ලියන්න. එය ප්‍රධාන පෙළට පසුව එකතු වේ.
- **PNG:** 2244 × 2804 px පත බාගත වේ.
- **PDF:** A4 තනි පිටුවක්, 16 pt margin, embedded JPEG එකක් සමඟ.
- **WhatsApp / Share:** උපාංගයේ share sheet එක විවෘත වේ. File share සහාය නැති browser එකක PNG එක බාගත කර WhatsApp එකෙන් අමුණන්න.
- **Print:** browser print dialog එක A4 ලෙස විවෘත වේ; PDF ලෙස save කළ හෝ print කළ හැක.

## Custom template

- **Template upload** මගින් ඔබේ පෝස්ටරය තෝරන්න. එය IndexedDB තුළ locally සුරැකේ; server එකට යන්නේ නැත.
- App එක placeholder එක auto-detect කරයි. **පෙළ ස්ථානය සකසන්න** තුළ කොටුව drag/resize කර **සුරකින්න** ඔබන්න.
- **Default** ඔබන විට built-in poster එකට සහ default region එකට පසු යයි.
- Region එක device එකේ localStorage තුළ සුරැකේ. Custom template එකක් නැවත upload කළ විට අලුත් auto-detected region එකක් යෙදේ.

## ආරක්ෂණය සහ පෞද්ගලිකත්වය

- Web app එකේ private key එකක් නැත; Admin app එක වෙනම APK එකකි.
- `web app/` ෆෝල්ඩරය පමණක් public host එකකට දෙන්න. Repository root එකේ ඇති Admin private key, keystore හෝ passwords public නොකරන්න.
- `pnm_transfer` cookie එකේ ඇත්තේ request key සහ approval token එක පමණි; දායකයාගේ නම හෝ දායකත්වය එහි නැත. එය host එකට request සමඟ යයි; දින 7කින් ඉවත් වේ. `pnm_activation` cookie එකත් එම verified key pair එකම durable local backup එකක් ලෙස තබයි; එය site data clear කළ විට ඉවත් වේ.
- Browser එකේ **site data clear** කිරීමෙන් activation, durable activation backups, custom template සහ region ඉවත් වේ.

## Local test

`file://` ලෙස `index.html` double-click කරන්න එපා; service worker, Web Crypto සහ install එයට වැඩ නොකරයි. `web app/` ෆෝල්ඩරයේ සිට static server එකක් ධාවනය කරන්න:

```bash
# Python 3
python -m http.server 8080
# පසුව http://localhost:8080 විවෘත කරන්න
```

හෝ:

```bash
npx serve .
```

## ගැටලු විසඳීම

| ගැටලුව | විසඳුම |
|---|---|
| App එක සකසමින් තිබේ | HTTPS හෝ localhost භාවිත කරන්න; `file://` වැඩ නොකරයි. |
| Install App නොපෙනේ | iPhone හි Safari Share → Add to Home Screen භාවිත කරන්න. Android හි browser menu එකේ Install app තෝරන්න. |
| Offline load නොවේ | පළමු load එක online කරන්න; service worker register වී ඇත්දැයි DevTools → Application → Service Workers බලන්න. |
| Update එක පෙනෙන්නේ නැත | `sw.js` cache version එක bump කර, app එක දෙවරක් reload කරන්න. |
| Approve Key වැරදිය | Request Key එක සහ Approve Key එක එකම උපාංගයේ එකම app එකට අයත්දැයි බලන්න; whitespace ඉවත් කරන්න. |
| iPhone installed app එකේ නැවත activate ඉල්ලයි | App එක දැන් localStorage, `pnm_activation` cookie සහ IndexedDB යන තැනක verified පිටපත් තබයි. Safari තුළ activate කර පසුව install කළා නම්, Success/Install තිරයේ Transfer code එක installed app එකේ Transfer code කොටුවට paste කරන්න. පළමුව Home Screen එකට එකතු කර installed app එක තුළ activate කිරීම වඩාත්ම විශ්වාසදායකයි. |
| PDF/PNG බාගත නොවේ | Browser downloads අවසර දෙන්න; private browsing එකෙන් බැහැර වන්න. |
| පත සාදන්නේ නැති වී හෝ දෝෂයක් පෙන්වයි | Internet connection එක බලන්න (Puter.js SDK එක js.puter.com වලින් load වේ). Model dropdown එකෙන් `gpt-image-2.6-flare` හෝ `gpt-image-2` උත්සාහ කරන්න; Sinhala දෝෂ පණිවිඩය අනුව (limit / moderation / network) නැවත උත්සාහ කරන්න. |
| ඡායාරූපයක් අවශ්‍ය යැයි කියයි | **Ref 1** (දායකයා) හෝ **Ref 2** (පිංකම) — අවම වශයෙන් එකක් එකතු කරන්න. දෙකම අවශ්‍ය නැත. |
| Title එක දෙවරක් පෙනේ | Title එක පෙරදසුනේ ඇත්තේ එක් element එකක් ලෙසය; එය canvas එකේ අඳින්නේ නැත. පැරණි version එකක් නම් service worker cache එක refresh කරන්න (`sw.js` `CACHE_NAME` bump). |
| පතේ හිස් තැන හඳුනාගැනීම වැරදියි | **පෙළ ස්ථානය සකසන්න** මගින් කොටුව අතින් තබා **සුරකින්න**. |

## ගොනු ව්‍යුහය

```text
web app/
  index.html
  manifest.webmanifest
  sw.js
  css/styles.css
  js/app.js
  js/activation.js
  js/storage.js
  js/text.js
  js/render.js
  js/poster.js
  js/imagegen.js
  js/puter.js
  js/detect.js
  js/overlay.js
  js/ai.js
  js/pdf.js
  js/pirith.js
  js/dharma.js
  js/crop.js
  js/install.js
  assets/template.png
  assets/title1.png
  assets/title2.png
  assets/title3.png
  assets/NotoSerifSinhala.ttf
  assets/OFL.txt
  icons/
```

Noto Serif Sinhala font එක SIL Open Font License යටතේ බෙදාහරිනු ලැබේ. බලපත්‍රය `assets/OFL.txt` තුළ ඇත.
"# Punyanumodana-web-app-pro" 
