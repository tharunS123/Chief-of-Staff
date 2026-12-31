import { useLayoutEffect, useState } from 'react';
import * as THREE from 'three';
import { getAllArt } from './artMetrics';

export interface CutoutTextures {
  get: (url: string) => THREE.Texture | null;
  /** True once every picture has either loaded or failed. */
  settled: boolean;
  hasFailed: (url: string) => boolean;
}

interface LoadState {
  loaded: ReadonlyMap<string, THREE.Texture>;
  failed: ReadonlySet<string>;
}

const EMPTY: LoadState = { loaded: new Map(), failed: new Set() };

/**
 * Loads the building and bot cutouts while `enabled`, and frees them afterwards.
 *
 * Call it outside the Canvas: anything inside waits for WebGL to start, and in a hidden page that
 * can be a long time. Textures need no renderer until they are first drawn.
 */
export function useCutoutTextures(enabled: boolean): CutoutTextures {
  const [state, setState] = useState<LoadState>(EMPTY);

  // A layout effect, so the requests go out before WebGL start-up ties up the main thread.
  useLayoutEffect(() => {
    if (!enabled) return;
    let active = true;
    const loader = new THREE.TextureLoader();
    const owned: THREE.Texture[] = [];

    for (const { url } of getAllArt()) {
      loader.load(
        url,
        (texture) => {
          if (!active) {
            texture.dispose();
            return;
          }
          // Left untagged so the shader reads the file's own values: see sceneShaders.
          texture.colorSpace = THREE.NoColorSpace;
          texture.minFilter = THREE.LinearMipmapLinearFilter;
          texture.anisotropy = 4;
          owned.push(texture);
          setState((prev) => ({ ...prev, loaded: new Map(prev.loaded).set(url, texture) }));
        },
        undefined,
        () => {
          if (active) setState((prev) => ({ ...prev, failed: new Set(prev.failed).add(url) }));
        },
      );
    }

    return () => {
      active = false;
      owned.forEach((texture) => texture.dispose());
      setState(EMPTY);
    };
  }, [enabled]);

  return {
    get: (url) => state.loaded.get(url) ?? null,
    settled: state.loaded.size + state.failed.size === getAllArt().length,
    hasFailed: (url) => state.failed.has(url),
  };
}
