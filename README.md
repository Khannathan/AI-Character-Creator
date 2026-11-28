# Character Forge

A video-game-style character creator that generates characters with OpenAI's image models (gpt-image), guided by **reference categories you define yourself**.

Create a category, describe its use case ("use only for the shape of the lips, ignore everything else"), and upload images to it. When you generate, the selected references are sent as image inputs, and the prompt tells the model which images belong to which category and exactly what each one is for.

## Quick start

Requires [Node.js](https://nodejs.org) 18.18 or newer.

```bash
npm install
npm start
```

Open http://localhost:5174, go to **Settings**, paste your OpenAI API key, and press **Test connection**.

For development with hot reload, run `npm run dev` and open http://localhost:5173.

## How it works

**References tab**
- Create categories as broad or narrow as you like: *Art Style*, *Face Shape*, *Lip Shape*, *Leather Armor Texture*, *Sword Design*…
- Each category has a **use case**. This text goes straight into the prompt, so say what to take *and* what to ignore.
- Pick a **default strength**: subtle, balanced or strong.
- Drag and drop images in (PNG, JPEG or WebP). Use **New uploads also go to** to add the same upload to several categories at once.
- **One image, many categories**: hover an image and click **Categories** to choose every category that uses it. The file is stored once. Removing it from one category keeps it in the others.
- **✂ Crop**: hover any reference and crop just part of it (a mouth, a patch of armor). The crop is saved to the current category by default, and you can pick others too. One photo can feed *Face Shape* whole and *Lip Shape* as a mouth crop, so the model gets less unrelated visual information.

**Create tab**
- Left: character attributes (identity, body sliders, face and hair, outfit, scene).
- Right: reference layers. Toggle a category on, choose which of its images to send, and set its strength. The counter shows how many images will be sent (OpenAI accepts at most 16).
- **Combine into one sheet** (per layer) tiles that category's selected images into one grid image, so the whole category uses 1 of the 16 slots. Each tile is lower resolution, which suits style and shape better than fine detail.
- Center: shape, quality, variant count and background options, plus **View prompt** to see exactly what will be sent.
- **Generate** gives a new interpretation of the same choices. Set the character up once and keep clicking: every click starts from your brief and active references only, and the picture on stage is not sent.
- **More Like This** adds the picture on stage (whichever variant is selected) as an extra reference, alongside your brief and references. The optional text box under the buttons lets you ask for a change ("darker armor") at the same time.
- **Clear stage** empties the stage so More Like This has nothing to build on.
- There is no hidden history on OpenAI's side: the Images API is stateless, and each request contains only what View prompt shows plus the listed images.

**Gallery tab**
- Every generated character is saved with its prompt and settings.
- **Put on stage** shows it on the Create tab, so More Like This builds on it.
- **Put on stage + load its brief** also restores the attributes and reference selections that produced it.

## Where things are stored

Everything stays on your computer in `./data` (change it with the `DATA_DIR` environment variable):

- `data/db.json`: categories and character metadata
- `data/refs/library/`: reference images (each stored once, linked from any number of categories)
- `data/sheets/`: cached contact sheets for combined categories
- `data/characters/`: generated images
- `data/settings.json`: your API key and model choice (your key can also come from the `OPENAI_API_KEY` environment variable)

The `data` folder is git-ignored. Your key is only sent to OpenAI, from the local server, never from the browser.

## Configuration

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `5174` | Server port |
| `HOST` | `127.0.0.1` | Bind address (local only by default) |
| `DATA_DIR` | `./data` | Where data is stored |
| `OPENAI_API_KEY` | (none) | Used if no key is saved in Settings |
| `OPENAI_BASE_URL` | `https://api.openai.com/v1` | API base URL |

## Troubleshooting

- **Windows: "running scripts is disabled on this system"** when running `npm`: use `npm.cmd install` / `npm.cmd start`, or run `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned` once in PowerShell.
- **"organization must be verified"**: OpenAI requires organization verification for gpt-image models. Do it in the OpenAI dashboard under Settings → Organization.
- **Model not found**: change the model in Settings (for example `gpt-image-1`).
- **`input_fidelity` rejected**: set Reference fidelity to "Model default" in Settings.
- Generation usually takes 20 to 90 seconds. High quality and more reference images take longer and cost more.

## Tests

```bash
npm test
```
