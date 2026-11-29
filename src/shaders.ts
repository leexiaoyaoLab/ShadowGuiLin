import * as THREE from 'three';

const THREE_PCF_5TAP_BLOCK = `shadow = (
\t\t\t\t\ttexture( shadowMap, vec3( shadowCoord.xy + vogelDiskSample( 0, 5, phi ) * radius, shadowCoord.z ) ) +
\t\t\t\t\ttexture( shadowMap, vec3( shadowCoord.xy + vogelDiskSample( 1, 5, phi ) * radius, shadowCoord.z ) ) +
\t\t\t\t\ttexture( shadowMap, vec3( shadowCoord.xy + vogelDiskSample( 2, 5, phi ) * radius, shadowCoord.z ) ) +
\t\t\t\t\ttexture( shadowMap, vec3( shadowCoord.xy + vogelDiskSample( 3, 5, phi ) * radius, shadowCoord.z ) ) +
\t\t\t\t\ttexture( shadowMap, vec3( shadowCoord.xy + vogelDiskSample( 4, 5, phi ) * radius, shadowCoord.z ) )
\t\t\t\t) * 0.2;`;

/**
 * Upgrades Three.js's built-in 5-tap shadow lookup on a scroll-receiving material into a
 * smooth multi-tap Gaussian-weighted Vogel-disk Soft Shadow penumbra GLSL kernel.
 * Preserves deep sumi-ink umbra density while feathering the outer shadow boundary
 * like real optical light diffusion across Xuan paper.
 */
export function applySoftShadowPenumbraShader(
  material: THREE.Material,
  sampleCount: 8 | 16 = 16
): void {
  const customShadowPars = THREE.ShaderChunk.shadowmap_pars_fragment.replace(
    THREE_PCF_5TAP_BLOCK,
    `float sumShadow = 0.0;
\t\t\t\tfloat sumWeight = 0.0;
\t\t\t\tfor ( int i = 0; i < ${sampleCount}; i ++ ) {
\t\t\t\t\tvec2 offset = vogelDiskSample( i, ${sampleCount}, phi );
\t\t\t\t\tfloat r2 = dot( offset, offset );
\t\t\t\t\t// Gaussian optical penumbra weight: dense core umbra + silky diffused outer edge
\t\t\t\t\tfloat w = exp( -1.65 * r2 );
\t\t\t\t\tsumShadow += texture( shadowMap, vec3( shadowCoord.xy + offset * radius, shadowCoord.z ) ) * w;
\t\t\t\t\tsumWeight += w;
\t\t\t\t}
\t\t\t\tshadow = smoothstep( 0.04, 0.96, sumShadow / sumWeight );`
  );

  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <shadowmap_pars_fragment>',
      customShadowPars
    );
  };
  material.customProgramCacheKey = () => `guilin_soft_shadow_penumbra_${sampleCount}`;
  material.needsUpdate = true;
}

/**
 * Custom GLSL Ink-Bleed Reveal Shader (`RevealShaderMaterial`)
 * Uniforms strictly matching Tech Spec §5:
 * - uProgress (0.0 -> 1.0): reveal cross-dissolve animation
 * - uProximityGlow (0.0 -> 1.0): celadon-gold halo around silhouette edge when Δθ < 20°
 * - uHintAlpha (0.0 -> 1.0): dashed silhouette outline hint ("灵犀")
 * - uTime: animated drifting river mist & subtle sunlight water shimmer
 * - uSilhouetteTex: binary target silhouette mask (black = shape, white = paper)
 * - uRealPhotoTex: high-res Guilin scenery artwork (procedural or custom URL)
 * - uPaperTex: Xuan paper fiber texture
 */
export function createRevealShaderMaterial(
  silhouetteTex: THREE.Texture,
  realPhotoTex: THREE.Texture,
  paperTex: THREE.Texture
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
    uniforms: {
      uProgress: { value: 0.0 },
      uProximityGlow: { value: 0.0 },
      uHintAlpha: { value: 0.0 },
      uTime: { value: 0.0 },
      uSilhouetteTex: { value: silhouetteTex },
      uRealPhotoTex: { value: realPhotoTex },
      uPaperTex: { value: paperTex },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uProgress;
      uniform float uProximityGlow;
      uniform float uHintAlpha;
      uniform float uTime;
      uniform sampler2D uSilhouetteTex;
      uniform sampler2D uRealPhotoTex;
      uniform sampler2D uPaperTex;

      varying vec2 vUv;

      // 2D Simplex-like value noise & FBM for organic ink bleed on Xuan paper
      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
      }

      float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash(i + vec2(0.0, 0.0)), hash(i + vec2(1.0, 0.0)), u.x),
          mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
          u.y
        );
      }

      float fbm(vec2 p) {
        float v = 0.0;
        float a = 0.52;
        mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
        for (int i = 0; i < 4; i++) {
          v += a * noise(p);
          p = rot * p * 2.04 + vec2(1.7, 9.2);
          a *= 0.5;
        }
        return v;
      }

      void main() {
        // 1. Pre-reveal gameplay (uProgress == 0): keep Xuan paper 100% pure real-time 3D cast shadows!
        // Never draw complete target silhouette outlines or spoiler contours on the scroll.
        if (uProgress <= 0.001) {
          discard;
        }

        // 2. Active Reveal Transition (uProgress: 0.0 -> 1.0)
        // Soft 5-tap optical feathering on silhouette mask so ink bloom seamlessly matches the soft cast shadow
        vec2 silPx = vec2(1.8 / 1024.0, 1.8 / 640.0);
        float silCenter = (
          texture2D(uSilhouetteTex, vUv).r * 0.40 +
          texture2D(uSilhouetteTex, vUv + vec2( silPx.x,  silPx.y)).r * 0.15 +
          texture2D(uSilhouetteTex, vUv + vec2(-silPx.x,  silPx.y)).r * 0.15 +
          texture2D(uSilhouetteTex, vUv + vec2( silPx.x, -silPx.y)).r * 0.15 +
          texture2D(uSilhouetteTex, vUv + vec2(-silPx.x, -silPx.y)).r * 0.15
        );
        float insideSil = 1.0 - silCenter;
        vec3 paperCol = texture2D(uPaperTex, vUv).rgb;
        // Subtle animated drifting river mist & gentle water shimmer in lower third
        vec2 photoUv = vUv;
        float waterMask = smoothstep(0.32, 0.08, vUv.y);
        photoUv.x += sin(vUv.y * 55.0 + uTime * 1.6) * 0.0014 * waterMask * uProgress;

        vec3 realPhoto = texture2D(uRealPhotoTex, photoUv).rgb;

        // Organic FBM ink diffusion mask spreading outward from silhouette & center
        float n = fbm(vUv * 6.5 + vec2(0.0, -uTime * 0.04));
        float fineFiber = noise(vUv * 42.0) * 0.08;
        float distFromCenter = length((vUv - vec2(0.5, 0.48)) * vec2(1.0, 1.25));

        // Phase 1 (0.0 -> 0.55): Ink blooms inside silhouette and bleeds softly into mineral cyan-green wash
        float p1 = smoothstep(0.0, 0.58, uProgress);
        float inkFront = p1 * 1.45 - (1.0 - insideSil) * 0.52 - distFromCenter * 0.45 + (n - 0.5) * 0.48 + fineFiber;
        float inkMask = smoothstep(0.0, 0.24, inkFront);

        // Mineral Qinglü Shanshui (青绿山水) intermediate ink wash palette
        vec3 deepInk = vec3(0.09, 0.13, 0.14);
        vec3 malachite = vec3(0.18, 0.42, 0.37);
        vec3 ochreGold = vec3(0.76, 0.65, 0.44);
        float bleedRing = smoothstep(0.02, 0.16, inkFront) * (1.0 - smoothstep(0.16, 0.38, inkFront));
        vec3 inkWashColor = mix(deepInk, malachite, smoothstep(0.2, 0.85, n * 0.65 + p1 * 0.55));
        inkWashColor = mix(inkWashColor, ochreGold, bleedRing * 0.55);

        // Phase 2 (0.42 -> 1.0): Seamless cross-dissolve into full Guilin scenery
        float p2 = smoothstep(0.38, 0.96, uProgress);
        float photoRevealMask = smoothstep(0.0, 0.28, p2 * 1.42 - distFromCenter * 0.35 + (n - 0.5) * 0.38);

        // Add living delicate drifting mist veil over the revealed landscape
        float mistNoise = fbm(vec2(vUv.x * 3.2 - uTime * 0.045, vUv.y * 4.5));
        float mistBand = smoothstep(0.18, 0.42, vUv.y) * smoothstep(0.68, 0.38, vUv.y);
        vec3 livePhoto = mix(realPhoto, vec3(0.95, 0.93, 0.88), mistNoise * mistBand * 0.18 * p2);

        // Blend paper -> ink wash -> real photo
        vec3 stageColor = mix(paperCol, inkWashColor, inkMask);
        vec3 finalColor = mix(stageColor, livePhoto, photoRevealMask);

        // Subtle Xuan paper deckle frame vignette at the outer edges of the scroll
        vec2 edgeDist = min(vUv, 1.0 - vUv);
        float borderVignette = smoothstep(0.0, 0.045, min(edgeDist.x * 1.4, edgeDist.y));
        finalColor = mix(paperCol * 0.96, finalColor, mix(1.0, borderVignette, 0.72));

        // Overall overlay opacity rises cleanly so real-time shadow transitions seamlessly into the ink bloom
        float overlayAlpha = clamp(max(inkMask * 0.96, photoRevealMask), 0.0, 1.0);
        // Keep subtle celadon glow edge during early bloom
        finalColor += vec3(0.28, 0.58, 0.52) * bleedRing * (1.0 - p2) * 0.25;

        gl_FragColor = vec4(finalColor, overlayAlpha);
      }
    `,
  });
}

/**
 * Custom rippling dark-mirror water shader for the foreground zen basin.
 * Reflects subtle warm amber & celadon sky light with real-time concentric ripples
 * excited by sculpture motion.
 */
export function createWaterShaderMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: false,
    uniforms: {
      uTime: { value: 0.0 },
      uExcite: { value: 0.0 },
      uProximity: { value: 0.0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vWorldPos;
      void main() {
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uExcite;
      uniform float uProximity;

      varying vec2 vUv;
      varying vec3 vWorldPos;

      void main() {
        vec2 centered = (vUv - 0.5) * 2.0;
        float dist = length(centered);

        // Concentric zen ripples radiating slowly from beneath the floating sculpture
        float r1 = sin(dist * 22.0 - uTime * 2.2) * exp(-dist * 1.6);
        float r2 = sin((vUv.x * 18.0 + vUv.y * 12.0) + uTime * 1.1) * 0.35;
        float r3 = cos((vUv.x * 14.0 - vUv.y * 20.0) - uTime * 1.45) * 0.25;
        float ripple = (r1 * (0.45 + uExcite * 0.9) + r2 + r3) * 0.5;

        // Perturbed normal for specular reflection
        vec3 normal = normalize(vec3(ripple * 0.14, 1.0, (r1 - r2) * 0.14));
        vec3 viewDir = normalize(cameraPosition - vWorldPos);

        float fresnel = pow(1.0 - max(dot(viewDir, normal), 0.0), 3.2);

        // Deep dark jade-ink basin water
        vec3 deepWater = vec3(0.032, 0.055, 0.062);
        vec3 skyReflect = mix(vec3(0.11, 0.16, 0.18), vec3(0.24, 0.42, 0.38), uProximity * 0.65);

        // Warm reflected glow from the illuminated Xuan paper scroll & suspended bronze shards
        vec3 lightDir = normalize(vec3(0.0, 2.8, -2.5));
        vec3 halfVec = normalize(lightDir + viewDir);
        float spec = pow(max(dot(normal, halfVec), 0.0), 42.0);
        vec3 warmGlow = mix(vec3(0.78, 0.66, 0.46), vec3(0.55, 0.85, 0.76), uProximity * 0.5);

        // Soft caustics shimmer directly beneath the sculpture center
        float centerShimmer = exp(-dist * dist * 3.2) * (0.14 + 0.08 * sin(uTime * 1.8 + r1 * 4.0));

        vec3 col = mix(deepWater, skyReflect, fresnel * 0.75);
        col += warmGlow * (spec * 0.48 + centerShimmer * (0.55 + uProximity * 0.55));

        // Subtle stone basin edge vignette
        float edgeMask = smoothstep(1.04, 0.72, dist);
        col *= mix(0.45, 1.0, edgeMask);

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
}

/**
 * Custom GLSL Locked-Shadow Highlight Overlay for the Xuan-paper scroll.
 * Reads a dynamically updated 1024x640 mask texture:
 * - R channel: union silhouette of all locked fragments' exact projected shadows
 * - G channel: most recently locked fragment(s) for a crisp golden lock-in pulse
 * Renders a refined antique-gold / celadon-jade luminous contour & warm inner sheen
 * strictly over locked shadows, fading cleanly to 0 during post-solve REVEAL/POSTCARD.
 */
export function createLockedShadowHighlightMaterial(
  lockedMaskTex: THREE.Texture
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1.5,
    polygonOffsetUnits: -1.5,
    uniforms: {
      uLockedMaskTex: { value: lockedMaskTex },
      uTime: { value: 0.0 },
      uFlash: { value: 0.0 },
      uOpacity: { value: 1.0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uLockedMaskTex;
      uniform float uTime;
      uniform float uFlash;
      uniform float uOpacity;

      varying vec2 vUv;

      void main() {
        if (uOpacity <= 0.001) {
          discard;
        }

        vec4 c = texture2D(uLockedMaskTex, vUv);
        float mask = c.r;
        float recent = c.g;

        vec2 px = vec2(1.0 / 1024.0, 1.0 / 640.0);
        vec2 rInner = px * 2.5;
        vec2 rOuter = px * 5.6;

        // 8-direction ring for crisp inner gilded contour along the union boundary
        float n0 = texture2D(uLockedMaskTex, vUv + vec2( rInner.x, 0.0)).r;
        float n1 = texture2D(uLockedMaskTex, vUv + vec2(-rInner.x, 0.0)).r;
        float n2 = texture2D(uLockedMaskTex, vUv + vec2(0.0,  rInner.y)).r;
        float n3 = texture2D(uLockedMaskTex, vUv + vec2(0.0, -rInner.y)).r;
        float n4 = texture2D(uLockedMaskTex, vUv + vec2( rInner.x * 0.71,  rInner.y * 0.71)).r;
        float n5 = texture2D(uLockedMaskTex, vUv + vec2(-rInner.x * 0.71,  rInner.y * 0.71)).r;
        float n6 = texture2D(uLockedMaskTex, vUv + vec2( rInner.x * 0.71, -rInner.y * 0.71)).r;
        float n7 = texture2D(uLockedMaskTex, vUv + vec2(-rInner.x * 0.71, -rInner.y * 0.71)).r;
        float minInner = min(min(min(n0, n1), min(n2, n3)), min(min(n4, n5), min(n6, n7)));

        // 8-direction ring for soft warm outer optical glow hugging the locked shadow on Xuan paper
        float o0 = texture2D(uLockedMaskTex, vUv + vec2( rOuter.x, 0.0)).r;
        float o1 = texture2D(uLockedMaskTex, vUv + vec2(-rOuter.x, 0.0)).r;
        float o2 = texture2D(uLockedMaskTex, vUv + vec2(0.0,  rOuter.y)).r;
        float o3 = texture2D(uLockedMaskTex, vUv + vec2(0.0, -rOuter.y)).r;
        float o4 = texture2D(uLockedMaskTex, vUv + vec2( rOuter.x * 0.71,  rOuter.y * 0.71)).r;
        float o5 = texture2D(uLockedMaskTex, vUv + vec2(-rOuter.x * 0.71,  rOuter.y * 0.71)).r;
        float o6 = texture2D(uLockedMaskTex, vUv + vec2( rOuter.x * 0.71, -rOuter.y * 0.71)).r;
        float o7 = texture2D(uLockedMaskTex, vUv + vec2(-rOuter.x * 0.71, -rOuter.y * 0.71)).r;
        float avgOuter = (o0 + o1 + o2 + o3 + o4 + o5 + o6 + o7) * 0.125;

        if (mask < 0.004 && avgOuter < 0.004) {
          discard;
        }

        float innerRim = smoothstep(0.06, 0.82, mask * (1.0 - minInner));
        float outerGlow = smoothstep(0.02, 0.58, avgOuter) * (1.0 - mask);
        float sheen = 0.5 + 0.5 * sin((vUv.x * 5.2 + vUv.y * 3.1) - uTime * 1.15);

        // Antique gold & celadon-jade palette harmonious with Guilin ink-wash scroll
        vec3 bodyTint = mix(vec3(0.42, 0.76, 0.67), vec3(0.92, 0.77, 0.42), 0.62 + 0.18 * sheen);
        vec3 rimColor = vec3(1.0, 0.89, 0.54);
        vec3 haloColor = vec3(0.93, 0.75, 0.36);
        vec3 flashColor = vec3(1.0, 0.95, 0.74);

        float bodyAlpha = mask * (0.24 + 0.05 * sheen);
        float rimAlpha = innerRim * 0.86;
        float haloAlpha = outerGlow * 0.42;
        float flashAlpha = recent * uFlash * 0.52;

        float totalAlpha = clamp(max(max(bodyAlpha, rimAlpha), max(haloAlpha, flashAlpha)), 0.0, 0.94) * uOpacity;
        if (totalAlpha <= 0.002) {
          discard;
        }

        vec3 col = mix(haloColor, bodyTint, smoothstep(0.0, 0.4, mask));
        col = mix(col, rimColor, clamp(innerRim * 0.92, 0.0, 1.0));
        col = mix(col, flashColor, clamp(recent * uFlash * 0.75, 0.0, 1.0));

        gl_FragColor = vec4(col, totalAlpha);
      }
    `,
  });
}

