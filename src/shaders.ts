import * as THREE from 'three';

const NOISE_GLSL = /* glsl */ `
float hash21(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
}

float valueNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash21(i + vec2(0.0, 0.0)), hash21(i + vec2(1.0, 0.0)), u.x),
    mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.52;
  mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
  for (int i = 0; i < 4; i++) {
    v += a * valueNoise(p);
    p = rot * p * 2.03 + vec2(1.7, 9.2);
    a *= 0.5;
  }
  return v;
}
`;

/**
 * High-Craft Deep Sumi-Ink Stage Backdrop ("深黛水墨舞台 + 底部 25% 漓江倒影水面"):
 * - Rich deep ink gradient from #0E1317 (top sky) to #1B252A (water horizon), layered with
 *   serene distant Guilin karst ink-mist silhouettes and a soft upper-left moonlight pool so
 *   cast shadows read clearly on the ink curtain (never flat gray fog!).
 * - Bottom 25% preserves a calm, luminous Li River surface with delicate silvery-white
 *   horizontal water ripples AND live rippled dark reflections of the floating 3D jade pieces!
 */
export function createInkBackdropMaterial(
  inkBackdropTex: THREE.Texture,
  shadowTex?: THREE.Texture
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    depthTest: false,
    depthWrite: false,
    uniforms: {
      uInkBackdropTex: { value: inkBackdropTex },
      uShadowTex: { value: shadowTex ?? inkBackdropTex },
      uViewportAspect: { value: 16 / 9 },
      uTexAspect: { value: 16 / 10 },
      uTime: { value: 0.0 },
      uProximity: { value: 0.0 },
      uReveal: { value: 0.0 },
      uLightTilt: { value: 0.0 },
      uDuskWarmth: { value: 0.0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = vec4(position.xy, 0.9999, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uInkBackdropTex;
      uniform sampler2D uShadowTex;
      uniform float uViewportAspect;
      uniform float uTexAspect;
      uniform float uTime;
      uniform float uProximity;
      uniform float uReveal;
      uniform float uLightTilt;
      uniform float uDuskWarmth;
      varying vec2 vUv;
      ${NOISE_GLSL}

      void main() {
        // Aspect-correct object-fit: cover UV transform for bespoke sumi-ink painting
        vec2 coverUv = vUv;
        if (uViewportAspect > uTexAspect) {
          float scaleY = uTexAspect / uViewportAspect;
          coverUv.y = (vUv.y - 0.5) * scaleY + 0.5;
        } else {
          float scaleX = uViewportAspect / uTexAspect;
          coverUv.x = (vUv.x - 0.5) * scaleX + 0.5;
        }

        // Exact bottom 25% calm Li River water boundary
        float waterline = 0.255;
        float isWater = smoothstep(waterline + 0.010, waterline - 0.008, vUv.y);
        vec2 sampleUv = coverUv;
        sampleUv.x += sin(vUv.y * 62.0 + uTime * 0.95) * 0.0018 * isWater;
        vec3 rawTex = texture2D(uInkBackdropTex, clamp(sampleUv, 0.001, 0.999)).rgb;

        // 1. Deep Sumi-Ink Stage Gradient (#0E1317 top -> #1B252A horizon/waterline)
        float skyT = clamp((vUv.y - waterline) / (1.0 - waterline), 0.0, 1.0);
        vec3 inkTop     = vec3(0.055, 0.075, 0.090); // #0E1317
        vec3 inkHorizon = vec3(0.106, 0.145, 0.165); // #1B252A
        vec3 stageSky = mix(inkHorizon, inkTop, pow(skyT, 0.72));

        // Layered atmospheric Guilin karst mist & distant mountain silhouettes (spoiler-free!)
        float mistN1 = fbm(vec2(vUv.x * 2.6 - uTime * 0.010, vUv.y * 3.0 + uTime * 0.004));
        float mistN2 = fbm(vec2(vUv.x * 5.0 + uTime * 0.008, vUv.y * 4.4 - uTime * 0.003));

        // Far pale misty karst range
        float r1 = waterline + 0.19
          + 0.075 * sin(vUv.x * 4.1 + 0.5)
          + 0.042 * sin(vUv.x * 8.9 - 1.1)
          + 0.022 * cos(vUv.x * 16.5 + 0.8)
          + mistN1 * 0.032;
        float m1 = smoothstep(r1 + 0.025, r1 - 0.018, vUv.y) * (1.0 - isWater);
        stageSky = mix(stageSky, vec3(0.080, 0.112, 0.128), m1 * 0.62);

        // Mid-distance darker ink karst peaks flanking left & right edges with misty valley center
        float valleyDip = 0.62 + 0.38 * smoothstep(0.10, 0.46, abs(vUv.x - 0.5));
        float r2 = waterline + (0.09 + 0.12 * valleyDip)
          + 0.055 * sin(vUv.x * 5.8 - 0.7)
          + 0.030 * sin(vUv.x * 12.2 + 0.4)
          + mistN2 * 0.020;
        float m2 = smoothstep(r2 + 0.018, r2 - 0.012, vUv.y) * (1.0 - isWater);
        stageSky = mix(stageSky, vec3(0.046, 0.068, 0.080), m2 * 0.78);

        // Soft luminous moonlit ink curtain behind the floating jade slabs so cast shadows pop cleanly!
        float curtainDist = length((vUv - vec2(0.50, 0.62)) * vec2(1.15, 1.55));
        float curtainPool = exp(-curtainDist * curtainDist * 2.1) * (1.0 - isWater);
        stageSky += vec3(0.085, 0.115, 0.128) * curtainPool * (0.72 + 0.28 * mistN1);

        // Soft upper-left moonlit spotlight halo anchoring the diagonal beam (responds to uLightTilt)
        vec2 moonCenter = vec2(0.09, clamp(0.88 + uLightTilt * 0.14, 0.52, 0.98));
        float sourceDist = length((vUv - moonCenter) * vec2(0.95, 1.12));
        float moonHalo = exp(-sourceDist * sourceDist * 2.4);
        vec3 moonCol = mix(vec3(0.125, 0.160, 0.175), vec3(0.195, 0.140, 0.095), uDuskWarmth);
        stageSky += moonCol * moonHalo * 0.78;
        stageSky += vec3(0.110, 0.085, 0.045) * moonHalo * uProximity * 0.25;
        stageSky += vec3(0.048, 0.024, 0.012) * (1.0 - skyT) * uDuskWarmth * 0.65;

        // Delicate mist ribbon drifting right above the Li River shoreline
        float shoreMist = exp(-pow((vUv.y - waterline - 0.035) * 14.0, 2.0));
        stageSky += vec3(0.075, 0.102, 0.114) * shoreMist * (0.45 + 0.55 * mistN1) * 0.72;

        // 2. Bottom 25% Calm Li River Water Surface (#1B252A -> #0D1418) + Silvery Ripples + Live Reflection!
        float waterDepth = clamp((waterline - vUv.y) / max(waterline, 0.001), 0.0, 1.0);
        vec3 waterCol = mix(vec3(0.106, 0.145, 0.165), vec3(0.044, 0.064, 0.076), pow(waterDepth, 0.75));

        // Subtle reflected mountain band in water
        float refMountain = smoothstep(0.52, 0.04, waterDepth) * (0.35 + 0.35 * smoothstep(0.12, 0.45, abs(vUv.x - 0.5)));
        waterCol = mix(waterCol, vec3(0.040, 0.058, 0.068), refMountain * 0.55);

        // Real-time dark rippled reflection of the floating 3D jade fragments above!
        vec2 refUv = vec2(
          0.5 + (vUv.x - 0.5) * 1.48,
          0.08 + waterDepth * 0.86
        );
        float waveDisp = sin(vUv.y * 145.0 - uTime * 1.35 + mistN1 * 4.0) * (0.007 + 0.014 * waterDepth);
        float waveDispY = cos(vUv.x * 28.0 + uTime * 0.90) * 0.008 * waterDepth;
        vec2 rSample = refUv + vec2(waveDisp, waveDispY);
        float inRefBounds =
          step(0.02, rSample.x) * step(rSample.x, 0.98) *
          step(0.02, rSample.y) * step(rSample.y, 0.98);
        float refMask = 0.0;
        if (inRefBounds > 0.5) {
          float s0 = texture2D(uShadowTex, rSample).r;
          float s1 = texture2D(uShadowTex, clamp(rSample + vec2(0.016, 0.0), 0.0, 1.0)).r;
          float s2 = texture2D(uShadowTex, clamp(rSample - vec2(0.016, 0.0), 0.0, 1.0)).r;
          float s3 = texture2D(uShadowTex, clamp(rSample + vec2(0.0, 0.014), 0.0, 1.0)).r;
          float s4 = texture2D(uShadowTex, clamp(rSample - vec2(0.0, 0.014), 0.0, 1.0)).r;
          refMask = (s0 * 0.36 + (s1 + s2 + s3 + s4) * 0.16);
        }
        // Horizontal ripple breakup slicing naturally through the dark water reflection
        float rippleSlice = 0.65 + 0.35 * sin(vUv.y * 175.0 + sin(vUv.x * 16.0) * 1.8 - uTime * 1.1);
        float refFade = smoothstep(0.02, 0.16, waterDepth) * (1.0 - smoothstep(0.65, 1.0, waterDepth));
        float darkRef = refMask * rippleSlice * refFade * (1.0 - uReveal);
        waterCol = mix(waterCol, vec3(0.018, 0.028, 0.035), clamp(darkRef * 0.78, 0.0, 0.80));

        // Delicate silvery-white horizontal water ripples shimmering quietly across the calm Li River
        float rLine1 = 0.5 + 0.5 * sin(vUv.y * 138.0 + sin(vUv.x * 9.5 + uTime * 0.25) * 1.6 - uTime * 0.85);
        float rLine2 = 0.5 + 0.5 * sin(vUv.y * 230.0 - sin(vUv.x * 14.0 - uTime * 0.20) * 1.2 + uTime * 0.60);
        float silverGlint = pow(rLine1, 5.0) * 0.65 + pow(rLine2, 7.0) * 0.35;
        float centerShimmer = exp(-pow((vUv.x - 0.48) * 1.9, 2.0));
        float rippleMask = (0.32 + 0.68 * centerShimmer) * smoothstep(0.0, 0.12, waterDepth) * (1.0 - 0.55 * darkRef);
        waterCol += vec3(0.66, 0.76, 0.80) * silverGlint * rippleMask * 0.20;

        // Razor-subtle misty horizon line separating river & sky
        float horizonLine = exp(-pow((vUv.y - waterline) * 110.0, 2.0));
        vec3 stageCol = mix(stageSky, waterCol, isWater);
        stageCol += vec3(0.16, 0.22, 0.24) * horizonLine * 0.38;

        // Subtle atmospheric depth from the bespoke ink painting in the outer framing edges & during reveal
        float edgeArtMask = smoothstep(0.42, 0.98, length((vUv - vec2(0.50, 0.58)) * vec2(1.12, 1.42))) * (1.0 - isWater);
        vec3 col = mix(stageCol, mix(stageCol, rawTex * 0.82, 0.42), edgeArtMask * (1.0 - uReveal));
        col = mix(col, rawTex, uReveal * 0.92);

        // Gentle ink-scroll edge vignette preserving HUD contrast
        float vignette = smoothstep(0.60, 1.14, length((vUv - vec2(0.5, 0.50)) * vec2(1.12, 1.22)));
        col = mix(col, vec3(0.024, 0.036, 0.044), vignette * 0.40);

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
}

/**
 * Volumetric Moonlit Spotlight Beam Shader ("左上方柔和月光聚光灯"):
 * Sweeps a refined, soft diagonal shaft of cool moonlit light from upper-left across the
 * floating flat jade slabs toward the dark sumi-ink curtain behind them.
 */
export function createTyndallBeamsMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    depthTest: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0.0 },
      uProximity: { value: 0.0 },
      uFade: { value: 1.0 },
      uLightTilt: { value: 0.0 },
      uDuskWarmth: { value: 0.0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = vec4(position.xy, 0.5, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uProximity;
      uniform float uFade;
      uniform float uLightTilt;
      uniform float uDuskWarmth;
      varying vec2 vUv;
      ${NOISE_GLSL}

      void main() {
        vec2 origin = vec2(-0.05, clamp(1.06 + uLightTilt * 0.24, 0.68, 1.25));
        vec2 delta = vUv - origin;
        float dist = length(delta);

        float angle = atan(-delta.y, delta.x);
        float beamCenter = 0.62 - uLightTilt * 0.28;
        float angularSpread = exp(-pow((angle - beamCenter) * 2.50, 2.0));

        float ray1 = 0.5 + 0.5 * sin(angle * 16.0 + uTime * 0.11);
        float ray2 = 0.5 + 0.5 * sin(angle * 27.0 - uTime * 0.08 + 1.2);
        float shafts = pow(ray1 * 0.62 + ray2 * 0.38, 1.65);

        float dust = fbm(vec2(angle * 6.0 + uTime * 0.02, dist * 2.8 - uTime * 0.035));
        float distAtten = smoothstep(0.05, 0.26, dist) * exp(-dist * 1.12);

        // Keep bottom 25% Li River surface clean and tranquil
        float vertFade = smoothstep(0.20, 0.40, vUv.y);
        float intensity = angularSpread * distAtten * vertFade * (0.48 + 0.52 * shafts) * (0.74 + 0.44 * dust);

        vec3 moonCol = mix(vec3(0.76, 0.86, 0.90), vec3(0.94, 0.78, 0.54), uDuskWarmth * 0.72);
        vec3 goldCol = vec3(0.90, 0.72, 0.42);
        vec3 beamCol = mix(moonCol, goldCol, smoothstep(0.05, 1.0, uProximity));

        float alpha = intensity * (0.165 + uProximity * 0.065) * uFade;
        if (alpha <= 0.002) discard;

        gl_FragColor = vec4(beamCol * alpha, alpha);
      }
    `,
  });
}

/**
 * Unified Center Composite Shadow-Screen Material ("月映素绢影幕 / 宣纸画卷幕布"):
 * Renders a luminous, backlit translucent Chinese Xuan-paper / silk lantern shadow screen
 * suspended gracefully behind the floating 3D jade slabs (well above the calm Li River below):
 * - During gameplay: floating jade pieces cast crisp, soft-edged sumi-ink shadows onto the
 *   glowing backlit Xuan-paper screen, and locked pieces fuse seamlessly into rich sumi-ink
 *   silhouettes on the illuminated scroll — eliminating dark-on-dark muddiness!
 * - Upon solving: the exact same silk scroll screen blooms via Qinglü Shanshui ink-bleed into
 *   the vivid real Guilin scenery photograph.
 */
export function createUnifiedCompositeMaterial(
  shadowTex: THREE.Texture,
  silhouetteTex: THREE.Texture,
  realPhotoTex: THREE.Texture,
  shadowTexSize = new THREE.Vector2(1280, 800),
  projRect = new THREE.Vector4(0, 0, 1, 1),
  illustrationTex: THREE.Texture = realPhotoTex
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: {
      uShadowTex: { value: shadowTex },
      uSilhouetteTex: { value: silhouetteTex },
      uRealPhotoTex: { value: realPhotoTex },
      uIllustrationTex: { value: illustrationTex },
      uShadowTexSize: { value: shadowTexSize },
      uProjRect: { value: projRect },
      uTime: { value: 0.0 },
      uProgress: { value: 0.0 },
      uArtStyleBlend: { value: 0.0 },
      uProximity: { value: 0.0 },
      uLockFlash: { value: 0.0 },
      uSolvedClean: { value: 0.0 },
      uHintGhost: { value: 0.0 },
      uLightTilt: { value: 0.0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uShadowTex;
      uniform sampler2D uSilhouetteTex;
      uniform sampler2D uRealPhotoTex;
      uniform sampler2D uIllustrationTex;
      uniform vec2 uShadowTexSize;
      uniform vec4 uProjRect;
      uniform float uTime;
      uniform float uProgress;
      uniform float uArtStyleBlend;
      uniform float uProximity;
      uniform float uLockFlash;
      uniform float uSolvedClean;
      uniform float uHintGhost;
      uniform float uLightTilt;

      varying vec2 vUv;
      ${NOISE_GLSL}

      // Smooth dense 17-tap isotropic circular Gaussian disk for buttery soft-shadow penumbra
      vec2 sampleSmoothShadow(vec2 uv, float radiusPx) {
        vec2 px = radiusPx / max(uShadowTexSize, vec2(1.0));
        vec2 sum = texture2D(uShadowTex, uv).rg * 0.16;

        vec2 r1 = px * 0.5;
        vec2 d1 = r1 * 0.70710678;
        sum += (
          texture2D(uShadowTex, uv + vec2( r1.x,  0.0 )).rg +
          texture2D(uShadowTex, uv + vec2(-r1.x,  0.0 )).rg +
          texture2D(uShadowTex, uv + vec2( 0.0,   r1.y)).rg +
          texture2D(uShadowTex, uv + vec2( 0.0,  -r1.y)).rg +
          texture2D(uShadowTex, uv + vec2( d1.x,  d1.y)).rg +
          texture2D(uShadowTex, uv + vec2(-d1.x,  d1.y)).rg +
          texture2D(uShadowTex, uv + vec2( d1.x, -d1.y)).rg +
          texture2D(uShadowTex, uv + vec2(-d1.x, -d1.y)).rg
        ) * 0.07;

        vec2 r2 = px;
        vec2 d2 = r2 * 0.70710678;
        sum += (
          texture2D(uShadowTex, uv + vec2( r2.x,  0.0 )).rg +
          texture2D(uShadowTex, uv + vec2(-r2.x,  0.0 )).rg +
          texture2D(uShadowTex, uv + vec2( 0.0,   r2.y)).rg +
          texture2D(uShadowTex, uv + vec2( 0.0,  -r2.y)).rg +
          texture2D(uShadowTex, uv + vec2( d2.x,  d2.y)).rg +
          texture2D(uShadowTex, uv + vec2(-d2.x,  d2.y)).rg +
          texture2D(uShadowTex, uv + vec2( d2.x, -d2.y)).rg +
          texture2D(uShadowTex, uv + vec2(-d2.x, -d2.y)).rg
        ) * 0.035;

        return sum;
      }

      // Subpixel anti-aliased sampling of the exact smooth vector silhouette mask (used only post-solve)
      float sampleCleanSilhouette(vec2 uv) {
        vec2 eps = vec2(0.55 / 1600.0, 0.55 / 1000.0);
        float c = 1.0 - texture2D(uSilhouetteTex, uv).r;
        float s =
          (1.0 - texture2D(uSilhouetteTex, uv + vec2( eps.x, 0.0)).r) +
          (1.0 - texture2D(uSilhouetteTex, uv + vec2(-eps.x, 0.0)).r) +
          (1.0 - texture2D(uSilhouetteTex, uv + vec2(0.0,  eps.y)).r) +
          (1.0 - texture2D(uSilhouetteTex, uv + vec2(0.0, -eps.y)).r);
        float avg = c * 0.52 + s * 0.12;
        return smoothstep(0.08, 0.92, avg);
      }

      // Delicate contour ring of the target silhouette used exclusively during the 2s 「剥离显影」 cue
      float sampleSilhouetteContour(vec2 uv) {
        vec2 stepPx = vec2(2.6 / 1600.0, 2.6 / 1000.0);
        float c = 1.0 - texture2D(uSilhouetteTex, uv).r;
        float n = 1.0 - texture2D(uSilhouetteTex, uv + vec2(0.0, stepPx.y)).r;
        float s = 1.0 - texture2D(uSilhouetteTex, uv - vec2(0.0, stepPx.y)).r;
        float e = 1.0 - texture2D(uSilhouetteTex, uv + vec2(stepPx.x, 0.0)).r;
        float w = 1.0 - texture2D(uSilhouetteTex, uv - vec2(stepPx.x, 0.0)).r;
        float grad = max(abs(n - s), abs(e - w));
        float edgeDiff = max(grad, abs(c - (n + s + e + w) * 0.25) * 2.2);
        return smoothstep(0.14, 0.72, edgeDiff);
      }

      // Clean mask ensuring shadows & silhouettes stay strictly inside the inner art window,
      // preserving generous, spotless Xuan-paper whitespace ("留白") around all four sides!
      float projBoundsMask(vec2 puv, float featherX, float featherY) {
        vec2 d = min(puv, 1.0 - puv);
        return smoothstep(0.0, featherX, d.x) * smoothstep(0.0, featherY, d.y);
      }

      void main() {
        // =====================================================================
        // 1. LUMINOUS BACKLIT CHINESE XUAN-PAPER / SILK SHADOW SCREEN ("月映素绢幕布")
        // Enlarged hanging scroll canvas with generous classical "留白" whitespace
        // around the centered silhouette so the ink image breathes like a gallery scroll!
        // =====================================================================
        vec2 edgeDist = min(vUv, 1.0 - vUv);
        float screenBodyX = smoothstep(0.006, 0.015, edgeDist.x);
        float screenBodyY = smoothstep(0.018, 0.028, edgeDist.y);
        float screenMask = screenBodyX * screenBodyY;

        // Subtle atmospheric backlight halo spilling softly around the silk screen edges
        float outerGlow =
          smoothstep(0.0, 0.015, edgeDist.x) *
          smoothstep(0.0, 0.026, edgeDist.y) *
          (1.0 - screenMask);

        // Delicate antique rosewood hanging scroll bars ("画轴") at top & bottom borders
        float barX = smoothstep(0.002, 0.008, edgeDist.x);
        float topBar = smoothstep(0.976, 0.980, vUv.y) * (1.0 - smoothstep(0.993, 0.998, vUv.y));
        float botBar = smoothstep(0.002, 0.007, vUv.y) * (1.0 - smoothstep(0.020, 0.024, vUv.y));
        float scrollBarMask = barX * clamp(topBar + botBar, 0.0, 1.0);
        float endCapMask = scrollBarMask * (1.0 - smoothstep(0.020, 0.027, edgeDist.x));

        // Xuan-paper fiber texture: fine laid-paper lines (帘纹) + organic mulberry clouding
        float paperCloud = fbm(vUv * vec2(12.5, 9.0));
        float laidLines = 0.5 + 0.5 * sin(vUv.y * 250.0 + paperCloud * 2.2);
        float inkCloud = fbm(vUv * vec2(6.5, 5.0) + vec2(uTime * 0.012, -uTime * 0.006));

        // Backlit moonlight gradient across the silk curtain (tracks uLightTilt vertically)
        float lampDist = length((vUv - vec2(0.46, 0.54 + uLightTilt * 0.14)) * vec2(0.98, 1.18));
        float lampGlow = exp(-lampDist * lampDist * 1.25);
        vec3 silkEdge = vec3(0.39, 0.45, 0.45);   // Serene moonlit celadon silk edge
        vec3 silkCore = vec3(0.67, 0.71, 0.68);   // Luminous backlit antique Xuan-paper center
        vec3 silkWarm = vec3(0.76, 0.73, 0.63);   // Subtle warm lantern parchment glow on alignment
        vec3 screenCol = mix(silkEdge, silkCore, clamp(lampGlow * 0.85 + 0.15, 0.0, 1.0));
        screenCol = mix(screenCol, silkWarm, lampGlow * (0.20 + 0.44 * uProximity + 0.24 * uSolvedClean));
        // Subtle Xuan-paper grain & laid-screen texture
        screenCol *= 0.96 + 0.055 * paperCloud + 0.018 * laidLines;

        // Whisper-fine outer antique silk mounting hairline border ("绫边细框")
        float outerRuleX =
          smoothstep(0.017, 0.0195, edgeDist.x) * (1.0 - smoothstep(0.0205, 0.023, edgeDist.x)) *
          smoothstep(0.030, 0.034, edgeDist.y);
        float outerRuleY =
          smoothstep(0.029, 0.0315, edgeDist.y) * (1.0 - smoothstep(0.0325, 0.035, edgeDist.y)) *
          smoothstep(0.018, 0.022, edgeDist.x);
        float outerRule = clamp(outerRuleX + outerRuleY, 0.0, 1.0) * screenMask;
        screenCol = mix(screenCol, vec3(0.83, 0.79, 0.69), outerRule * 0.32);

        // =====================================================================
        // 2. EXACT 1:1 INNER PROJECTION WINDOW -> SPOTLESS "留白" MARGINS OUTSIDE
        // =====================================================================
        vec2 projSize = max(uProjRect.zw - uProjRect.xy, vec2(0.001));
        vec2 projUv = (vUv - uProjRect.xy) / projSize;

        float offsetWeight = (1.0 - smoothstep(0.45, 0.98, uProximity)) * (1.0 - uSolvedClean);
        vec2 castUv = projUv + vec2(-0.036, 0.030) * offsetWeight;
        float penumbraPx = mix(5.2, 1.8, smoothstep(0.10, 0.96, uProximity));

        float castMask = projBoundsMask(castUv, 0.012, 0.014);
        float lockedMask = projBoundsMask(projUv, 0.010, 0.012);

        vec2 shiftedS = sampleSmoothShadow(clamp(castUv, 0.0, 1.0), penumbraPx);
        float unlockedShadow = clamp(shiftedS.r - shiftedS.g, 0.0, 1.0) * castMask;
        float lockedShadow = sampleSmoothShadow(clamp(projUv, 0.0, 1.0), mix(2.5, 1.4, uProximity)).g * lockedMask;

        float unlockedCore = smoothstep(0.10, 0.84, unlockedShadow);
        float lockedCore = smoothstep(0.12, 0.84, lockedShadow);

        // Expressive translucent sumi-ink tones on backlit Xuan paper (rich slate-ink, NEVER dead #000!)
        vec3 unlockedInkCol = mix(vec3(0.24, 0.30, 0.32), vec3(0.14, 0.19, 0.22), unlockedCore * (0.85 + 0.15 * inkCloud));
        vec3 lockedInkCol   = mix(vec3(0.16, 0.22, 0.25), vec3(0.09, 0.13, 0.16), lockedCore * (0.84 + 0.18 * inkCloud));

        // Blend live shadows naturally onto the glowing backlit Xuan-paper curtain
        vec3 liveOnScreen = mix(screenCol, unlockedInkCol, unlockedCore * mix(0.58, 0.76, uProximity));
        // Subtle warm lock-flash silk bloom when a shard clicks into place
        liveOnScreen += vec3(0.16, 0.14, 0.09) * uLockFlash * lockedCore * 0.22;
        liveOnScreen = mix(liveOnScreen, lockedInkCol, lockedCore * 0.88);

        // 2s 「剥离显影」 tea-gold contour cue along target silhouette boundary (non-spoiler outline only!)
        if (uHintGhost > 0.004) {
          float ghostContour = sampleSilhouetteContour(clamp(projUv, 0.0, 1.0)) * lockedMask;
          float ghostPulse = 0.78 + 0.22 * sin(uTime * 5.2);
          liveOnScreen = mix(
            liveOnScreen,
            vec3(0.92, 0.78, 0.48),
            clamp(ghostContour * uHintGhost * ghostPulse * 0.68, 0.0, 0.72)
          );
        }

        // Exact anti-aliased sumi-ink silhouette centered inside the Xuan-paper whitespace once solved
        float cleanSil = sampleCleanSilhouette(clamp(projUv, 0.0, 1.0)) * lockedMask;
        vec3 coreInkCol = vec3(0.085, 0.122, 0.145);
        vec3 solvedOnScreen = mix(screenCol, mix(vec3(0.15, 0.20, 0.23), coreInkCol, 0.72 + 0.28 * inkCloud), cleanSil * 0.92);

        vec3 canvasCol = mix(liveOnScreen, solvedOnScreen, uSolvedClean);

        // Rosewood hanging scroll bars + antique brass finials
        float barCylShade = 0.72 + 0.28 * sin((vUv.y > 0.5 ? (vUv.y - 0.976) : (vUv.y - 0.002)) / 0.022 * 3.14159);
        vec3 woodCol = vec3(0.14, 0.11, 0.095) * barCylShade;
        vec3 brassCol = vec3(0.56, 0.47, 0.30) * barCylShade;
        vec3 barFinalCol = mix(woodCol, brassCol, endCapMask);

        if (uProgress <= 0.001) {
          float bodyAlpha = screenMask * 0.86;
          float glowAlpha = outerGlow * 0.18;
          float outAlpha = clamp(max(max(bodyAlpha, scrollBarMask * 0.96), glowAlpha), 0.0, 1.0);
          if (outAlpha <= 0.003) discard;

          vec3 outCol = canvasCol;
          if (outerGlow > 0.001 && screenMask < 0.99) {
            outCol = mix(vec3(0.52, 0.58, 0.56), canvasCol, screenMask);
          }
          outCol = mix(outCol, barFinalCol, scrollBarMask);
          gl_FragColor = vec4(outCol, outAlpha);
          return;
        }

        // =====================================================================
        // 3. UNIFIED POST-SOLVE REVEAL FRAMED INSIDE THE XUAN-PAPER SCROLL MOUNT:
        // Organic FBM Qinglü Shanshui ink-bleed blooms inside the inner painting
        // window (projUv 0..1), preserving the serene Xuan-paper "留白" scroll border!
        // =====================================================================
        float innerPaintMask = projBoundsMask(projUv, 0.004, 0.005);
        float insideSil = cleanSil;

        vec2 photoUv = clamp(projUv, 0.0, 1.0);
        float waterShimmerMask = smoothstep(0.30, 0.06, photoUv.y);
        photoUv.x = clamp(photoUv.x + sin(photoUv.y * 52.0 + uTime * 1.4) * 0.0011 * waterShimmerMask * uProgress, 0.0, 1.0);
        vec3 realPhoto = texture2D(uRealPhotoTex, photoUv).rgb;
        vec3 illusArt = texture2D(uIllustrationTex, photoUv).rgb;
        vec3 targetArt = mix(realPhoto, illusArt, clamp(uArtStyleBlend, 0.0, 1.0));

        float n = fbm(photoUv * 6.0 + vec2(0.0, -uTime * 0.030));
        float distFromCenter = length((photoUv - vec2(0.5, 0.48)) * vec2(1.0, 1.18));

        float p1 = smoothstep(0.0, 0.56, uProgress);
        float inkFront = p1 * 1.48 - (1.0 - insideSil) * 0.48 - distFromCenter * 0.42 + (n - 0.5) * 0.44;
        float bloomMask = smoothstep(0.0, 0.24, inkFront) * innerPaintMask;

        vec3 malachite = vec3(0.16, 0.40, 0.36);
        vec3 ochreGold = vec3(0.84, 0.69, 0.40);
        float bleedRing = smoothstep(0.02, 0.16, inkFront) * (1.0 - smoothstep(0.16, 0.38, inkFront)) * innerPaintMask;
        vec3 washCol = mix(coreInkCol, malachite, smoothstep(0.2, 0.85, n * 0.65 + p1 * 0.55));
        washCol = mix(washCol, ochreGold, bleedRing * 0.55);

        float p2 = smoothstep(0.36, 0.96, uProgress);
        float photoMask = smoothstep(0.0, 0.28, p2 * 1.44 - distFromCenter * 0.34 + (n - 0.5) * 0.36) * innerPaintMask;

        float mistBand = smoothstep(0.16, 0.42, photoUv.y) * smoothstep(0.66, 0.36, photoUv.y);
        vec3 livePhoto = mix(targetArt, vec3(0.92, 0.91, 0.86), inkCloud * mistBand * 0.10 * p2);

        // Warm museum parchment tone for the surrounding Xuan-paper scroll border during reveal
        vec3 mountedScrollBg = mix(canvasCol, mix(screenCol, vec3(0.82, 0.79, 0.71), 0.35), p2 * (1.0 - innerPaintMask));

        vec3 stageCol = mix(mountedScrollBg, washCol, bloomMask);
        vec3 revealCol = mix(stageCol, livePhoto, photoMask);
        revealCol += vec3(0.34, 0.62, 0.54) * bleedRing * (1.0 - p2) * 0.24;

        // Delicate antique gold-silk mat hairline framing the inner painting window ("画心细框")
        vec2 pd = min(projUv, 1.0 - projUv);
        float matX = smoothstep(-0.004, -0.001, pd.x) * (1.0 - smoothstep(0.001, 0.004, pd.x)) * smoothstep(-0.004, 0.002, pd.y);
        float matY = smoothstep(-0.005, -0.0015, pd.y) * (1.0 - smoothstep(0.0015, 0.005, pd.y)) * smoothstep(-0.004, 0.002, pd.x);
        float innerMatRule = clamp(matX + matY, 0.0, 1.0) * p2;
        revealCol = mix(revealCol, vec3(0.76, 0.68, 0.52), innerMatRule * 0.52);
        revealCol = mix(revealCol, vec3(0.86, 0.82, 0.72), outerRule * 0.22);

        float revealBodyAlpha = screenMask * mix(0.86, 0.96, p2);
        float outAlpha = clamp(max(max(revealBodyAlpha, scrollBarMask * 0.96), outerGlow * 0.18), 0.0, 1.0);
        if (outAlpha <= 0.003) discard;

        vec3 finalCol = mix(revealCol, barFinalCol, scrollBarMask);
        gl_FragColor = vec4(finalCol, outAlpha);
      }
    `,
  });
}

/**
 * Restrained Peripheral Golden Motes Material:
 * Whisper-subtle tiny dust motes drifting slowly outside the central sculpture area.
 */
export function createGoldenSparksMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0.0 },
      uPixelRatio: { value: 1.0 },
      uIntensity: { value: 0.32 },
    },
    vertexShader: /* glsl */ `
      attribute float aScale;
      attribute float aPhase;
      attribute float aWarmth;
      uniform float uTime;
      uniform float uPixelRatio;
      varying float vTwinkle;
      varying float vWarmth;

      void main() {
        vec3 pos = position;
        pos.x += sin(uTime * 0.20 + aPhase * 6.2831) * 0.12;
        pos.y += cos(uTime * 0.24 + aPhase * 4.7123) * 0.10;

        vec4 mvPos = modelViewMatrix * vec4(pos, 1.0);
        gl_Position = projectionMatrix * mvPos;
        gl_PointSize = aScale * uPixelRatio * (62.0 / max(1.5, -mvPos.z));
        vTwinkle = 0.45 + 0.55 * sin(uTime * (0.75 + aPhase * 0.85) + aPhase * 12.0);
        vWarmth = aWarmth;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uIntensity;
      varying float vTwinkle;
      varying float vWarmth;

      void main() {
        vec2 c = gl_PointCoord - 0.5;
        float r = length(c);
        if (r > 0.5) discard;

        float core = exp(-r * r * 30.0);
        float halo = exp(-r * r * 7.5) * 0.30;
        float alpha = (core + halo) * vTwinkle * uIntensity;

        vec3 pearl = vec3(0.84, 0.90, 0.92);
        vec3 gold  = vec3(0.92, 0.74, 0.42);
        vec3 col = mix(pearl, gold, vWarmth);

        gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.72));
      }
    `,
  });
}
