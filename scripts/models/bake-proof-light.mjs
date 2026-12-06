// Rebuild the neutral reflection map after changing the studio lights or upgrading Three.
// Run once with Playwright's Chromium installed. CHROME_PATH can select a local Chrome.
import { chromium } from "playwright";
import { build } from "esbuild";
import { fileURLToPath, URL } from "node:url";
import { Buffer } from "node:buffer";
import process from "node:process";
import console from "node:console";
import { mkdir, writeFile } from "node:fs/promises";
import { gzipSync } from "node:zlib";

const root = fileURLToPath(new URL("../../", import.meta.url));
const { outputFiles } = await build({
  stdin: {
    contents: `
    import * as T from "three";
    import {studioLight} from "./src/lib/studio-light";
    window.bake = () => {
      const renderer = new T.WebGLRenderer({alpha:true});
      const env = studioLight(renderer, true);
      const gl = renderer.getContext();
      const levels = env.texture.mipmaps.length;
      const bytes = [env.width & 255, env.width >> 8, levels, 1];
      for (let level=0; level<levels; level++) {
        const side=env.width >> level;
        for (let face=0; face<6; face++) {
          // File-backed cube textures use the opposite X axis from render targets.
          renderer.setRenderTarget(env,face<2?1-face:face,level);
          const pixels=new Float32Array(side*side*4);
          gl.readPixels(0,0,side,side,gl.RGBA,gl.FLOAT,pixels);
          if (gl.getError()!==gl.NO_ERROR) throw Error("Cannot read studio lighting");
          for(let y=0;y<side;y++){let last=0;for(let x=0;x<side;x++){
            const i=(y*side+side-1-x)*4;
            if(pixels[i]!==pixels[i+1] || pixels[i]!==pixels[i+2]) throw Error("Lighting is no longer neutral");
            if(!(pixels[i]>=0 && pixels[i]<=128))throw Error("Light outside encoding range");
            const value=Math.round(255*Math.log1p(pixels[i])/Math.log(129));
            bytes.push((value-last)&255);last=value;
          }}
        }
      }
      if(!bytes.slice(4).some(Boolean))throw Error("Empty studio lighting");
      renderer.setRenderTarget(null);env.dispose();renderer.dispose();
      let binary="";
      for(let i=0;i<bytes.length;i+=8192)binary+=String.fromCharCode(...bytes.slice(i,i+8192));
      return btoa(binary);
    };`,
    resolveDir: root,
    loader: "ts",
  },
  bundle: true,
  write: false,
  format: "iife",
  logLevel: "silent",
});
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH,
  args: ["--enable-unsafe-swiftshader"],
});
try {
  const page = await browser.newPage();
  await page.addScriptTag({ content: outputFiles[0].text });
  const bytes = Buffer.from(await page.evaluate("window.bake()"), "base64");
  const dir = new URL("../../src/assets/lighting/", import.meta.url);
  await mkdir(dir, { recursive: true });
  const file = new URL("5039-studio.bin", dir);
  const compressed = gzipSync(bytes, { level: 9 });
  await writeFile(file, compressed);
  console.log(
    "5039 studio light: " +
      compressed.length +
      " bytes, " +
      bytes.readUInt16LE(0) +
      " px, " +
      bytes[2] +
      " levels",
  );
} finally {
  await browser.close();
}
