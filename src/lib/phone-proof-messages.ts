import type { Side } from "./blank-design";
export type SurfaceSize = { width: number; height: number; pixelRatio: number };
export type ProofMessage =
  | {
      type: "init";
      canvas: OffscreenCanvas;
      viewport: SurfaceSize;
      url: string;
      shape: string;
    }
  | { type: "size"; width: number; height: number }
  | { type: "ink"; image: ImageBitmap }
  | { type: "paper"; side: Side; paper: "natural" | "white"; hex: string }
  | { type: "view"; x: number; y: number; z: number }
  | { type: "rotate"; x: number; y: number }
  | { type: "zoom"; factor: number }
  | { type: "active"; value: boolean }
  | { type: "prepare" };
export type ProofReply = "loaded" | "prepared" | "unavailable";
