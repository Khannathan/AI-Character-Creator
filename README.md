# Character Forge

A video-game-style character creator that generates characters with **ComfyUI**, built around the **Anima Turbo** anime model, and guided by reference categories you define yourself.

Upload reference images once, crop them, and tag them into categories. Each category can add **prompt tags** and/or feed its images into a **reference slot** (a Load Image node in your ComfyUI workflow, typically wired to an Anima IP-Adapter or the Anima Ref Adapter).

> The previous version, which used OpenAI's image API, is on the `openai-version` branch.

## What you need

1. **ComfyUI**, running on your PC ([desktop app or portable build](https://www.comfy.org/download)). Keep it updated: Anima is supported natively.
2. **Anima Turbo** model files (from [circlestone-labs/Anima](https://huggingface.co/circlestone-labs/Anima)):
   - the Anima Turbo checkpoint → `ComfyUI/models/diffusion_models/`
   - `qwen_3_06b_base.safetensors` → `ComfyUI/models/text_encoders/`
   - `qwen_image_vae.safetensors` → `ComfyUI/models/vae/`
3. Optional, for image references: a reference node for Anima, for example
   - [ComfyUI-Anima-Ref-Adapter](https://github.com/ArcAnima/ComfyUI-Anima-Ref-Adapter): character identity from a reference picture. Its author notes it was trained on Anima base and not tested on the full Turbo model.
   - [comfyui-anima-ipadapter](https://github.com/Wenaka2004/comfyui-anima-ipadapter)
4. [Node.js](https://nodejs.org) 18.18 or newer.

## Quick start

```bash
npm install
npm start
```

(On Windows PowerShell, if you see "running scripts is disabled", use `npm.cmd install` / `npm.cmd start`.)

Open http://localhost:5174, then:

1. **Settings → ComfyUI address**: usually `http://127.0.0.1:8188`. Press **Save & test connection**.
2. **Build your workflow in ComfyUI**: start from Anima's example workflow (drag the example image from the Anima model page into ComfyUI). Turbo works best with **CFG 1** and **8 to 12 steps** (sampler `euler` or `er_sde`). To use image references, add a **Load Image** node wired into your adapter node. Make sure it generates correctly in ComfyUI first.
3. In ComfyUI choose **Workflow → Export (API)** and load that `.json` file in **Settings → Workflow**. The app finds the prompt, seed and size nodes, and lists each **Load Image** node as a reference slot.
4. For each slot, give it a name and choose the number its **subtle / balanced / strong** buttons control (for example the adapter's `weight` or `ref_guidance`), with a value for each.
5. **References tab**: give categories tags and/or a slot.

## How it works

**References tab**
- Categories can be as broad or narrow as you like: *Character*, *Art Style*, *Leather Armor*…
- **Prompt tags** are added to the prompt while the category is on. Anima reads Danbooru-style tags: lowercase, comma separated, spaces instead of underscores. Tags are the most reliable way to steer details like a texture.
- **Images feed** picks the reference slot that receives the category's selected images. If several images go into one slot (from one or several categories), they are tiled into one grid image, since a Load Image node takes one picture.
- Upload images by drag and drop. **New uploads also go to** adds them to several categories at once. **Categories** on an image changes which categories use it, and the file is stored only once.
- **✂ Crop** saves part of an image (a face, a piece of armor) as a new reference. It goes to the current category by default.

**Create tab**
- The brief (presentation, species, outfit, pose…) is turned into tags. The name is only for your gallery.
- **Generate** queues your workflow with a new random seed, the brief, and the active categories. The picture on stage is never used.
- **More Like This** starts from the picture on stage (image-to-image). **Change %** controls how far it may drift (denoise). The text box adds extra tags for that run. Your workflow needs a KSampler (or another sampler with `latent_image` and `denoise`) and a VAE Decode node for this.
- **View prompt** shows the exact prompt, the negative prompt and what each reference slot receives.
- A slot with no active category is switched off: its strength is set to 0 and it gets a blank image. If your adapter still shows through at 0, point the slot's strength at a different input in Settings.
- **Clear stage** empties the stage. ComfyUI itself keeps no memory between runs, so there is nothing else to reset.

**Goon Mode** (switch in the top bar)
- With Goon Mode on, each reference image has a **☆ Big Goon** button to mark it as *The Big Goon*.
- With Goon Mode off, those images are hidden everywhere, are never sent to ComfyUI, and characters made with them are hidden from the gallery. Crops of a marked image are marked too.

**Gallery tab**
- Every result is saved with its prompt, seed and the references used.
- **Put on stage** shows it on the Create tab so More Like This can build on it. **Put on stage + load its brief** also restores the settings that made it.

## Where things are stored

Everything stays on your computer in `./data` (change it with `DATA_DIR`):

- `data/db.json`: categories and character metadata
- `data/settings.json`: ComfyUI address, workflow and slot settings
- `data/refs/library/`: reference images (each stored once)
- `data/sheets/`: cached tiled sheets
- `data/characters/`: generated images

Uploaded references are also copied into ComfyUI's `input/character-forge/` folder when you generate.

## Configuration

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `5174` | App port |
| `HOST` | `127.0.0.1` | Bind address (local only by default) |
| `DATA_DIR` | `./data` | Where data is stored |
| `COMFYUI_URL` | `http://127.0.0.1:8188` | Default ComfyUI address |

## Troubleshooting

- **"This is the regular workflow format"**: export with **Workflow → Export (API)**, not Save or Export.
- **"Could not reach ComfyUI"**: check that ComfyUI is running and the address in Settings matches the one ComfyUI prints at startup.
- **ComfyUI rejected the workflow**: the message lists the node and problem, usually a missing model file or custom node. Fix it in ComfyUI, re-export and load the workflow again.
- **The first generation is slow**: ComfyUI loads the model on the first run.

## Development

```bash
npm run dev   # app with hot reload on http://localhost:5173
npm test
```
