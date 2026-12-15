import http from "node:http";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(__dirname, "../..");
const threePath = resolve(repoRoot, "node_modules/three/build/three.module.js");
const outputDir = resolve(repoRoot, "wwwroot/games/whale-ocean/sprites");

const FRAME_WIDTH = 512;
const FRAME_HEIGHT = 256;
const SUPERSAMPLE = 2;
const COLS = 4;
const ROWS = 3;
const FRAMES = 12;

const SPECIES_CONFIG = [
    { kind: "sardine", fps: 15, category: "small" },
    { kind: "bluefish", fps: 15, category: "small" },
    { kind: "mackerel", fps: 15, category: "small" },
    { kind: "snook", fps: 12, category: "medium" },
    { kind: "grouper", fps: 12, category: "medium" },
    { kind: "barracuda", fps: 12, category: "medium" },
    { kind: "tuna", fps: 10, category: "large" },
    { kind: "swordfish", fps: 10, category: "large" },
    { kind: "shark", fps: 10, category: "shark" },
    { kind: "whale", fps: 8, category: "whale" }
];

const PALETTES = ["lima", "ciano"];

function buildBakeHtml() {
    return `<!doctype html>
<html>
<head><meta charset="utf-8"><title>Whale Ocean Sprite Baker</title></head>
<body style="margin:0;background:transparent;">
<script type="module">
import * as THREE from "/three.module.js";

const FRAME_W = ${FRAME_WIDTH};
const FRAME_H = ${FRAME_HEIGHT};
const SS = ${SUPERSAMPLE};
const RENDER_W = FRAME_W * SS;
const RENDER_H = FRAME_H * SS;
const COLS = ${COLS};
const ROWS = ${ROWS};
const FRAMES = ${FRAMES};

const renderer = new THREE.WebGLRenderer({
    alpha: true,
    antialias: true,
    preserveDrawingBuffer: true,
    premultipliedAlpha: false,
    powerPreference: "high-performance"
});
renderer.setSize(RENDER_W, RENDER_H, false);
renderer.setPixelRatio(1);
renderer.setClearColor(0x000000, 0);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.14;

const atlasCanvas = document.createElement("canvas");
atlasCanvas.width = FRAME_W * COLS;
atlasCanvas.height = FRAME_H * ROWS;
const atlasCtx = atlasCanvas.getContext("2d", { willReadFrequently: true });

const frameCanvas = document.createElement("canvas");
frameCanvas.width = FRAME_W;
frameCanvas.height = FRAME_H;
const frameCtx = frameCanvas.getContext("2d", { willReadFrequently: true });

const PALETTE_DEFS = {
    lima: {
        dorsal: "#17471f",
        upper: "#4ea31c",
        highlight: "#9ae32b",
        flank: "#34802a",
        belly: "#83ba85",
        fin: "#256124",
        finTip: "#a3ed39",
        rim: "#b2ff47",
        iris: "#c9ff6b",
        stripe: "#0c2611"
    },
    ciano: {
        dorsal: "#083347",
        upper: "#0d89a3",
        highlight: "#2fe8f0",
        flank: "#106782",
        belly: "#7ab8c9",
        fin: "#0b4f66",
        finTip: "#5df2fc",
        rim: "#6ef9ff",
        iris: "#7afaff",
        stripe: "#051d2b"
    }
};

function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
function lerp(a, b, t) { return a + (b - a) * t; }
function smoothstep(edge0, edge1, x) {
    const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
    return t * t * (3 - 2 * t);
}

// Smooth C-infinity fusiform profile: exact peak at uPeak with zero curvature discontinuity
function fusiform(u, maxR, uPeak, minTail, snoutSharp = 0.55) {
    const cu = clamp(u, 0, 1);
    if (cu <= 0) return 0.001;
    const a = snoutSharp;
    const b = a * (1 - uPeak) / uPeak;
    const peakVal = Math.pow(uPeak, a) * Math.pow(1 - uPeak, b);
    const val = (Math.pow(cu, a) * Math.pow(1 - cu, b)) / Math.max(1e-6, peakVal);
    return lerp(minTail * smoothstep(0.05, 0.35, cu), maxR, val);
}

const SPECIES_SPECS = {
    sardine: {
        kind: "sardine",
        length: 2.85,
        rx: (u) => fusiform(u, 0.23, 0.34, 0.048, 0.52),
        rz: (u) => 0.56 * SPECIES_SPECS.sardine.rx(u) + 0.015,
        yCenter: (u) => 0.02 * Math.sin(u * Math.PI),
        waveMode: "lateral",
        waveAmp: 0.28,
        waveFreq: 4.4,
        headYaw: 0.028,
        rollAmp: 0.08,
        tailType: "forked",
        tailSpan: 0.36,
        tailWidth: 0.32,
        dorsal: [{ uStart: 0.40, uEnd: 0.56, height: 0.23, sweep: 0.14 }],
        pectoral: { u: 0.25, y: -0.09, length: 0.30, width: 0.11, sweep: 0.42, droop: 0.30 },
        pelvic: { u: 0.47, y: -0.17, length: 0.15, width: 0.07 },
        anal: { uStart: 0.70, uEnd: 0.83, height: 0.11 },
        eye: { u: 0.095, y: 0.038, r: 0.044 },
        pattern: "sardine",
        cameraPitch: 0.17,
        cameraYaw: 0.09,
        camScale: 1.0
    },
    bluefish: {
        kind: "bluefish",
        length: 2.85,
        rx: (u) => fusiform(u, 0.31, 0.35, 0.068, 0.52),
        rz: (u) => 0.62 * SPECIES_SPECS.bluefish.rx(u) + 0.018,
        yCenter: (u) => 0.025 * Math.sin(u * Math.PI),
        waveMode: "lateral",
        waveAmp: 0.27,
        waveFreq: 4.2,
        headYaw: 0.03,
        rollAmp: 0.075,
        tailType: "notched",
        tailSpan: 0.40,
        tailWidth: 0.36,
        dorsal: [
            { uStart: 0.33, uEnd: 0.49, height: 0.17, sweep: 0.10 },
            { uStart: 0.54, uEnd: 0.77, height: 0.21, sweep: 0.14 }
        ],
        pectoral: { u: 0.26, y: -0.09, length: 0.34, width: 0.13, sweep: 0.40, droop: 0.28 },
        pelvic: { u: 0.34, y: -0.22, length: 0.16, width: 0.08 },
        anal: { uStart: 0.59, uEnd: 0.78, height: 0.15 },
        eye: { u: 0.10, y: 0.048, r: 0.045 },
        pattern: "bluefish",
        cameraPitch: 0.17,
        cameraYaw: 0.09,
        camScale: 1.0
    },
    mackerel: {
        kind: "mackerel",
        length: 2.95,
        rx: (u) => fusiform(u, 0.26, 0.36, 0.044, 0.54),
        rz: (u) => 0.66 * SPECIES_SPECS.mackerel.rx(u) + 0.016,
        yCenter: (u) => 0.015 * Math.sin(u * Math.PI),
        waveMode: "lateral",
        waveAmp: 0.25,
        waveFreq: 4.5,
        headYaw: 0.025,
        rollAmp: 0.07,
        tailType: "forked",
        tailSpan: 0.39,
        tailWidth: 0.34,
        dorsal: [
            { uStart: 0.34, uEnd: 0.48, height: 0.24, sweep: 0.15 },
            { uStart: 0.58, uEnd: 0.72, height: 0.16, sweep: 0.11 }
        ],
        finlets: { uStart: 0.76, uEnd: 0.93, count: 4, height: 0.055 },
        pectoral: { u: 0.25, y: -0.07, length: 0.32, width: 0.11, sweep: 0.42, droop: 0.28 },
        pelvic: { u: 0.35, y: -0.19, length: 0.15, width: 0.07 },
        anal: { uStart: 0.60, uEnd: 0.74, height: 0.14 },
        eye: { u: 0.092, y: 0.038, r: 0.042 },
        pattern: "mackerel",
        cameraPitch: 0.17,
        cameraYaw: 0.09,
        camScale: 1.0
    },
    snook: {
        kind: "snook",
        length: 2.95,
        rx: (u) => fusiform(u, 0.30, 0.37, 0.068, 0.55),
        rz: (u) => 0.58 * SPECIES_SPECS.snook.rx(u) + 0.016,
        yCenter: (u) => -0.035 * Math.exp(-((u - 0.08) ** 2) / 0.008) + 0.025 * Math.sin(u * Math.PI),
        waveMode: "lateral",
        waveAmp: 0.24,
        waveFreq: 3.9,
        headYaw: 0.025,
        rollAmp: 0.06,
        tailType: "notched",
        tailSpan: 0.42,
        tailWidth: 0.36,
        dorsal: [
            { uStart: 0.36, uEnd: 0.50, height: 0.25, sweep: 0.16 },
            { uStart: 0.55, uEnd: 0.74, height: 0.21, sweep: 0.14 }
        ],
        pectoral: { u: 0.27, y: -0.10, length: 0.34, width: 0.14, sweep: 0.38, droop: 0.30 },
        pelvic: { u: 0.34, y: -0.22, length: 0.19, width: 0.09 },
        anal: { uStart: 0.62, uEnd: 0.76, height: 0.18 },
        eye: { u: 0.105, y: 0.042, r: 0.044 },
        pattern: "snook",
        cameraPitch: 0.16,
        cameraYaw: 0.09,
        camScale: 1.0
    },
    grouper: {
        kind: "grouper",
        length: 2.75,
        rx: (u) => fusiform(u, 0.41, 0.36, 0.115, 0.50),
        rz: (u) => 0.68 * SPECIES_SPECS.grouper.rx(u) + 0.022,
        yCenter: (u) => 0.032 * Math.sin(u * Math.PI),
        waveMode: "lateral",
        waveAmp: 0.22,
        waveFreq: 3.6,
        headYaw: 0.024,
        rollAmp: 0.055,
        tailType: "paddle",
        tailSpan: 0.42,
        tailWidth: 0.38,
        dorsal: [
            { uStart: 0.30, uEnd: 0.79, height: 0.22, sweep: 0.09, crest: true }
        ],
        pectoral: { u: 0.27, y: -0.13, length: 0.38, width: 0.20, sweep: 0.30, droop: 0.32 },
        pelvic: { u: 0.33, y: -0.29, length: 0.20, width: 0.10 },
        anal: { uStart: 0.62, uEnd: 0.80, height: 0.19 },
        eye: { u: 0.105, y: 0.072, r: 0.048 },
        pattern: "grouper",
        cameraPitch: 0.16,
        cameraYaw: 0.09,
        camScale: 1.0
    },
    barracuda: {
        kind: "barracuda",
        length: 3.15,
        rx: (u) => fusiform(u, 0.20, 0.40, 0.048, 0.65),
        rz: (u) => 0.64 * SPECIES_SPECS.barracuda.rx(u) + 0.015,
        yCenter: (u) => 0.01 * Math.sin(u * Math.PI),
        waveMode: "lateral",
        waveAmp: 0.23,
        waveFreq: 4.3,
        headYaw: 0.02,
        rollAmp: 0.055,
        tailType: "forked",
        tailSpan: 0.38,
        tailWidth: 0.36,
        dorsal: [
            { uStart: 0.44, uEnd: 0.56, height: 0.19, sweep: 0.14 },
            { uStart: 0.67, uEnd: 0.79, height: 0.20, sweep: 0.16 }
        ],
        pectoral: { u: 0.26, y: -0.07, length: 0.27, width: 0.10, sweep: 0.40, droop: 0.28 },
        pelvic: { u: 0.44, y: -0.16, length: 0.14, width: 0.07 },
        anal: { uStart: 0.69, uEnd: 0.80, height: 0.16 },
        eye: { u: 0.125, y: 0.032, r: 0.040 },
        pattern: "barracuda",
        cameraPitch: 0.16,
        cameraYaw: 0.08,
        camScale: 1.0
    },
    tuna: {
        kind: "tuna",
        length: 2.85,
        rx: (u) => fusiform(u, 0.41, 0.38, 0.052, 0.56),
        rz: (u) => 0.72 * SPECIES_SPECS.tuna.rx(u) + 0.018,
        yCenter: (u) => 0.022 * Math.sin(u * Math.PI),
        waveMode: "lateral",
        waveAmp: 0.19,
        waveFreq: 3.5,
        headYaw: 0.015,
        rollAmp: 0.045,
        tailType: "lunate",
        tailSpan: 0.54,
        tailWidth: 0.34,
        dorsal: [
            { uStart: 0.33, uEnd: 0.49, height: 0.25, sweep: 0.18 },
            { uStart: 0.56, uEnd: 0.68, height: 0.26, sweep: 0.22 }
        ],
        finlets: { uStart: 0.72, uEnd: 0.93, count: 5, height: 0.055 },
        pectoral: { u: 0.27, y: -0.06, length: 0.48, width: 0.14, sweep: 0.52, droop: 0.28 },
        pelvic: { u: 0.34, y: -0.27, length: 0.16, width: 0.08 },
        anal: { uStart: 0.59, uEnd: 0.70, height: 0.23 },
        eye: { u: 0.10, y: 0.048, r: 0.045 },
        pattern: "tuna",
        cameraPitch: 0.16,
        cameraYaw: 0.09,
        camScale: 1.0
    },
    swordfish: {
        kind: "swordfish",
        length: 3.15,
        rx: (u) => {
            // Smooth rostrum bill from u=0..0.24 blending cleanly into muscular torso
            const bill = lerp(0.012, 0.082, Math.pow(clamp(u / 0.24, 0, 1), 1.3));
            const torso = fusiform(clamp((u - 0.18) / 0.82, 0, 1), 0.33, 0.30, 0.055, 0.62);
            const blend = smoothstep(0.18, 0.27, u);
            return lerp(bill, torso, blend);
        },
        rz: (u) => {
            const billZ = lerp(0.016, 0.07, Math.pow(clamp(u / 0.24, 0, 1), 1.2));
            return lerp(billZ, 0.68 * SPECIES_SPECS.swordfish.rx(u) + 0.016, smoothstep(0.18, 0.28, u));
        },
        yCenter: (u) => 0.02 + 0.02 * Math.sin(smoothstep(0.22, 1.0, u) * Math.PI),
        waveMode: "lateral",
        waveAmp: 0.20,
        waveFreq: 3.6,
        headYaw: 0.014,
        rollAmp: 0.045,
        tailType: "lunate",
        tailSpan: 0.54,
        tailWidth: 0.36,
        dorsal: [
            { uStart: 0.38, uEnd: 0.53, height: 0.44, sweep: 0.26 },
            { uStart: 0.78, uEnd: 0.87, height: 0.10, sweep: 0.10 }
        ],
        pectoral: { u: 0.36, y: -0.15, length: 0.46, width: 0.14, sweep: 0.48, droop: 0.34 },
        anal: { uStart: 0.72, uEnd: 0.84, height: 0.17 },
        eye: { u: 0.27, y: 0.048, r: 0.042 },
        pattern: "swordfish",
        cameraPitch: 0.15,
        cameraYaw: 0.08,
        camScale: 1.0
    },
    shark: {
        kind: "shark",
        length: 3.05,
        rx: (u) => fusiform(u, 0.32, 0.36, 0.062, 0.58),
        rz: (u) => 0.74 * SPECIES_SPECS.shark.rx(u) + 0.02,
        yCenter: (u) => -0.025 * Math.exp(-((u - 0.08) ** 2) / 0.01) + 0.025 * Math.sin(u * Math.PI),
        waveMode: "lateral",
        waveAmp: 0.24,
        waveFreq: 3.7,
        headYaw: 0.018,
        rollAmp: 0.04,
        tailType: "heterocercal",
        tailSpan: 0.54,
        tailWidth: 0.44,
        dorsal: [
            { uStart: 0.36, uEnd: 0.52, height: 0.46, sweep: 0.25 },
            { uStart: 0.75, uEnd: 0.84, height: 0.13, sweep: 0.10 }
        ],
        pectoral: { u: 0.27, y: -0.17, length: 0.58, width: 0.22, sweep: 0.52, droop: 0.38 },
        pelvic: { u: 0.56, y: -0.18, length: 0.20, width: 0.11 },
        anal: { uStart: 0.76, uEnd: 0.85, height: 0.11 },
        eye: { u: 0.10, y: 0.035, r: 0.032 },
        pattern: "shark",
        cameraPitch: 0.16,
        cameraYaw: 0.09,
        camScale: 1.0
    },
    whale: {
        kind: "whale",
        length: 3.10,
        rx: (u) => fusiform(u, 0.38, 0.30, 0.076, 0.52),
        rz: (u) => 0.86 * SPECIES_SPECS.whale.rx(u) + 0.026,
        yCenter: (u) => {
            const throat = -0.048 * Math.exp(-((u - 0.23) ** 2) / 0.016);
            return throat + 0.02 * Math.sin(u * Math.PI);
        },
        waveMode: "vertical",
        waveAmp: 0.24,
        waveFreq: 3.0,
        headPitch: 0.015,
        rollAmp: 0.0,
        tailType: "flukes",
        tailSpan: 0.94,
        tailWidth: 0.42,
        dorsal: [
            { uStart: 0.63, uEnd: 0.72, height: 0.12, sweep: 0.12 }
        ],
        pectoral: { u: 0.30, y: -0.19, length: 0.74, width: 0.22, sweep: 0.54, droop: 0.38 },
        eye: { u: 0.19, y: -0.025, r: 0.036 },
        pattern: "whale",
        cameraPitch: 0.28,
        cameraYaw: 0.16,
        camScale: 1.0
    }
};

function createSkinTextures(spec, palette) {
    const w = 512, h = 256;
    const colorCanvas = document.createElement("canvas");
    colorCanvas.width = w; colorCanvas.height = h;
    const ctx = colorCanvas.getContext("2d");

    const bumpCanvas = document.createElement("canvas");
    bumpCanvas.width = w; bumpCanvas.height = h;
    const bctx = bumpCanvas.getContext("2d");

    const grad = ctx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0.0, palette.dorsal);
    grad.addColorStop(0.18, palette.upper);
    grad.addColorStop(0.32, palette.highlight);
    grad.addColorStop(0.52, palette.flank);
    grad.addColorStop(0.78, palette.belly);
    grad.addColorStop(1.0, palette.belly);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    bctx.fillStyle = "#808080";
    bctx.fillRect(0, 0, w, h);

    const sheen = ctx.createLinearGradient(0, h * 0.24, 0, h * 0.52);
    sheen.addColorStop(0, "rgba(255,255,255,0)");
    sheen.addColorStop(0.45, "rgba(255,255,255,0.20)");
    sheen.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = sheen;
    ctx.fillRect(0, h * 0.22, w, h * 0.32);

    if (spec.pattern === "sardine" || spec.pattern === "bluefish") {
        ctx.strokeStyle = "rgba(255,255,255,0.06)";
        ctx.lineWidth = 1;
        bctx.strokeStyle = "#8d8d8d";
        bctx.lineWidth = 1;
        for (let x = 115; x < w - 20; x += 11) {
            for (let y = 30; y < h * 0.72; y += 12) {
                ctx.beginPath();
                ctx.arc(x + ((y / 12) % 2) * 5, y, 5, -0.7, 0.7);
                ctx.stroke();
                bctx.beginPath();
                bctx.arc(x + ((y / 12) % 2) * 5, y, 5, -0.7, 0.7);
                bctx.stroke();
            }
        }
    } else if (spec.pattern === "mackerel") {
        ctx.strokeStyle = palette.stripe;
        ctx.lineWidth = 4.5;
        ctx.globalAlpha = 0.52;
        for (let x = 135; x < w - 35; x += 18) {
            ctx.beginPath();
            ctx.moveTo(x, 0);
            ctx.bezierCurveTo(x - 6, h * 0.12, x + 8, h * 0.24, x - 3, h * 0.36);
            ctx.stroke();
        }
        ctx.globalAlpha = 1;
    } else if (spec.pattern === "snook") {
        ctx.strokeStyle = "#08171c";
        ctx.lineWidth = 5;
        ctx.globalAlpha = 0.76;
        ctx.beginPath();
        ctx.moveTo(135, h * 0.44);
        ctx.quadraticCurveTo(w * 0.6, h * 0.46, w - 6, h * 0.5);
        ctx.stroke();
        ctx.globalAlpha = 1;
    } else if (spec.pattern === "grouper") {
        let seed = 1337;
        const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
        for (let i = 0; i < 180; i++) {
            const x = 60 + rnd() * (w - 80);
            const y = 12 + rnd() * (h * 0.66);
            const rx = 5 + rnd() * 10;
            const ry = 4 + rnd() * 7;
            ctx.fillStyle = rnd() > 0.45 ? "rgba(8, 28, 22, 0.28)" : "rgba(255, 255, 220, 0.13)";
            ctx.beginPath();
            ctx.ellipse(x, y, rx, ry, rnd() * 0.8, 0, Math.PI * 2);
            ctx.fill();
            bctx.fillStyle = "rgba(150,150,150,0.20)";
            bctx.beginPath();
            bctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
            bctx.fill();
        }
    } else if (spec.pattern === "barracuda") {
        ctx.fillStyle = "rgba(6, 22, 24, 0.28)";
        for (let x = 145; x < w - 40; x += 22) {
            ctx.beginPath();
            ctx.moveTo(x, 0);
            ctx.lineTo(x + 8, 0);
            ctx.lineTo(x + 2, h * 0.44);
            ctx.lineTo(x - 4, h * 0.44);
            ctx.closePath();
            ctx.fill();
        }
    } else if (spec.pattern === "tuna") {
        const cap = ctx.createLinearGradient(0, 0, 0, h * 0.34);
        cap.addColorStop(0, palette.stripe);
        cap.addColorStop(0.7, palette.dorsal);
        cap.addColorStop(1, "rgba(0,0,0,0)");
        ctx.fillStyle = cap;
        ctx.fillRect(0, 0, w, h * 0.34);
    } else if (spec.pattern === "shark") {
        ctx.fillStyle = palette.belly;
        ctx.beginPath();
        ctx.moveTo(0, h * 0.60);
        ctx.bezierCurveTo(w * 0.35, h * 0.56, w * 0.70, h * 0.64, w, h * 0.62);
        ctx.lineTo(w, h);
        ctx.lineTo(0, h);
        ctx.closePath();
        ctx.fill();

        for (let g = 0; g < 5; g++) {
            const gx = w * (0.215 + g * 0.022);
            ctx.strokeStyle = "rgba(3, 14, 18, 0.75)";
            ctx.lineWidth = 3.0;
            ctx.beginPath();
            ctx.moveTo(gx, h * 0.36);
            ctx.quadraticCurveTo(gx + 3, h * 0.47, gx - 1, h * 0.56);
            ctx.stroke();

            bctx.strokeStyle = "#3a3a3a";
            bctx.lineWidth = 3.6;
            bctx.beginPath();
            bctx.moveTo(gx, h * 0.36);
            bctx.quadraticCurveTo(gx + 3, h * 0.47, gx - 1, h * 0.56);
            bctx.stroke();
        }
    } else if (spec.pattern === "whale") {
        for (let y = h * 0.66; y < h * 0.96; y += 7) {
            ctx.strokeStyle = "rgba(5, 22, 26, 0.44)";
            ctx.lineWidth = 2.0;
            ctx.beginPath();
            ctx.moveTo(w * 0.08, y);
            ctx.quadraticCurveTo(w * 0.28, y + 2, w * 0.46, y);
            ctx.stroke();

            bctx.strokeStyle = "#484848";
            bctx.lineWidth = 2.4;
            bctx.beginPath();
            bctx.moveTo(w * 0.08, y);
            bctx.quadraticCurveTo(w * 0.28, y + 2, w * 0.46, y);
            bctx.stroke();
        }
        let seed = 4242;
        const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
        for (let i = 0; i < 70; i++) {
            ctx.fillStyle = "rgba(255,255,255,0.06)";
            ctx.beginPath();
            ctx.ellipse(50 + rnd() * (w - 90), 20 + rnd() * (h * 0.55), 3 + rnd() * 8, 2 + rnd() * 4, rnd(), 0, Math.PI * 2);
            ctx.fill();
        }
    }

    // Subtle operculum gill curve for bony fish
    if (spec.pattern !== "shark" && spec.pattern !== "whale") {
        const gillU = spec.kind === "swordfish" ? 0.34 : 0.22;
        const gx = w * gillU;
        ctx.strokeStyle = "rgba(4, 18, 18, 0.45)";
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.arc(gx - 12, h * 0.46, 26, -0.7, 0.7);
        ctx.stroke();
        bctx.strokeStyle = "#525252";
        bctx.lineWidth = 2.5;
        bctx.beginPath();
        bctx.arc(gx - 12, h * 0.46, 26, -0.7, 0.7);
        bctx.stroke();
    }

    const mouthEnd = spec.pattern === "swordfish" ? w * 0.26 : w * 0.14;
    const mouthStart = spec.pattern === "swordfish" ? w * 0.16 : w * 0.015;
    ctx.strokeStyle = "rgba(4, 16, 18, 0.70)";
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(mouthStart, h * 0.56);
    ctx.quadraticCurveTo((mouthStart + mouthEnd) * 0.5, h * 0.58, mouthEnd, h * 0.54);
    ctx.stroke();

    const colorTex = new THREE.CanvasTexture(colorCanvas);
    colorTex.colorSpace = THREE.SRGBColorSpace;
    colorTex.flipY = false;
    colorTex.wrapS = THREE.ClampToEdgeWrapping;
    colorTex.wrapT = THREE.MirroredRepeatWrapping;
    colorTex.needsUpdate = true;

    const bumpTex = new THREE.CanvasTexture(bumpCanvas);
    bumpTex.flipY = false;
    bumpTex.wrapS = THREE.ClampToEdgeWrapping;
    bumpTex.wrapT = THREE.MirroredRepeatWrapping;
    bumpTex.needsUpdate = true;

    return { colorTex, bumpTex };
}

function createFinMaterial(palette, isTail = false) {
    const c = document.createElement("canvas");
    c.width = 128; c.height = 128;
    const ctx = c.getContext("2d");
    const grad = ctx.createLinearGradient(0, 0, 128, 0);
    grad.addColorStop(0, palette.fin);
    grad.addColorStop(0.65, palette.flank);
    grad.addColorStop(1, palette.finTip);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 128, 128);

    ctx.strokeStyle = "rgba(255,255,255,0.12)";
    ctx.lineWidth = 1.4;
    for (let y = 8; y < 128; y += 9) {
        ctx.beginPath();
        ctx.moveTo(0, 64 + (y - 64) * 0.35);
        ctx.lineTo(128, y);
        ctx.stroke();
    }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.flipY = false;
    return new THREE.MeshStandardMaterial({
        map: tex,
        roughness: isTail ? 0.36 : 0.42,
        metalness: 0.14,
        transparent: true,
        opacity: 0.93,
        side: THREE.DoubleSide
    });
}

function buildBodyGeometry(spec) {
    const segU = 64;
    const segV = 32;
    const positions = [];
    const uvs = [];
    const indices = [];
    const baseCoords = [];

    for (let iu = 0; iu <= segU; iu++) {
        const u = iu / segU;
        const x = (0.5 - u) * spec.length;
        const rx = spec.rx(u);
        const rz = spec.rz(u);
        const yc = spec.yCenter(u);
        for (let iv = 0; iv <= segV; iv++) {
            const phi = (iv / segV) * Math.PI * 2;
            const cosP = Math.cos(phi);
            const sinP = Math.sin(phi);
            const y = yc + rx * cosP;
            const z = rz * sinP;
            positions.push(x, y, z);
            baseCoords.push({ x, y, z, u });
            const dorsalToBelly = 0.5 - 0.5 * cosP;
            uvs.push(u, dorsalToBelly);
        }
    }

    const rowStride = segV + 1;
    for (let iu = 0; iu < segU; iu++) {
        for (let iv = 0; iv < segV; iv++) {
            const a = iu * rowStride + iv;
            const b = (iu + 1) * rowStride + iv;
            const c = (iu + 1) * rowStride + iv + 1;
            const d = iu * rowStride + iv + 1;
            indices.push(a, b, d);
            indices.push(b, c, d);
        }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    geo.userData.baseCoords = baseCoords;
    return geo;
}

function buildFinBladeGeometry(shapeFn, segU = 16, segV = 10, thickness = 0.014) {
    const positions = [];
    const uvs = [];
    const indices = [];
    const baseCoords = [];
    for (let iu = 0; iu <= segU; iu++) {
        const s = iu / segU;
        for (let iv = 0; iv <= segV; iv++) {
            const t = iv / segV;
            const pt = shapeFn(s, t);
            const thick = thickness * (1 - t * 0.85) * Math.sin(s * Math.PI);
            positions.push(pt.x, pt.y, pt.z + thick);
            uvs.push(t, s);
            baseCoords.push({
                x: pt.x, y: pt.y, z: pt.z + thick, u: pt.u,
                isPec: pt.isPec, pecSide: pt.pecSide, pecT: pt.pecT,
                isTail: pt.isTail, tailT: pt.tailT
            });
        }
    }
    const stride = segV + 1;
    for (let iu = 0; iu < segU; iu++) {
        for (let iv = 0; iv < segV; iv++) {
            const a = iu * stride + iv;
            const b = (iu + 1) * stride + iv;
            const c = (iu + 1) * stride + iv + 1;
            const d = iu * stride + iv + 1;
            indices.push(a, b, d, b, c, d);
        }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    geo.userData.baseCoords = baseCoords;
    return geo;
}

function buildDorsalFinGeometry(spec, fin) {
    return buildFinBladeGeometry((s, t) => {
        const uBase = lerp(fin.uStart, fin.uEnd, s);
        const rootY = spec.yCenter(uBase) + spec.rx(uBase) * 0.80;
        // Rounded falcate dorsal profile that tapers smoothly to a point/arch at tip
        const arch = fin.crest
            ? Math.sin(Math.pow(s, 0.72) * Math.PI) * (0.85 + 0.15 * Math.sin(s * Math.PI * 5))
            : Math.sin(Math.pow(s, 0.56) * Math.PI);
        const h = fin.height * arch * t;
        const sweepBack = -fin.sweep * Math.pow(t, 1.15) * (0.35 + 0.65 * s);
        const u = clamp(uBase - sweepBack / spec.length, 0, 1.12);
        const x = (0.5 - uBase) * spec.length + sweepBack;
        return { x, y: rootY + h, z: 0, u };
    }, 20, 10, 0.016);
}

function buildAnalFinGeometry(spec, fin) {
    return buildFinBladeGeometry((s, t) => {
        const uBase = lerp(fin.uStart, fin.uEnd, s);
        const rootY = spec.yCenter(uBase) - spec.rx(uBase) * 0.80;
        const arch = Math.sin(Math.pow(s, 0.68) * Math.PI);
        const h = fin.height * arch * t;
        const sweepBack = -0.10 * Math.pow(t, 1.1) * (0.3 + 0.7 * s);
        const x = (0.5 - uBase) * spec.length + sweepBack;
        return { x, y: rootY - h, z: 0, u: uBase };
    }, 14, 8, 0.012);
}

function buildPectoralFinGeometry(spec, pec, sideSign) {
    return buildFinBladeGeometry((s, t) => {
        const u = pec.u;
        const x0 = (0.5 - u) * spec.length;
        const z0 = sideSign * (spec.rz(u) * 0.62);
        // Taper chord cleanly to a rounded/sickle tip at t=1 (never a flat rectangle)
        const tipTaper = 1 - Math.pow(t, 1.45) * 0.86;
        const chord = pec.width * tipTaper * Math.sin(Math.pow(s, 0.68) * Math.PI);
        const leadingSweep = -pec.sweep * Math.pow(t, 1.2) * pec.length;
        const x = x0 + leadingSweep - chord * (s - 0.15);
        const y = pec.y - pec.droop * Math.pow(t, 1.08) * pec.length;
        const farTuck = sideSign < 0 ? 0.62 : 1.0;
        const z = z0 + sideSign * farTuck * pec.length * t * 0.78;
        return { x, y, z, u: clamp(u - leadingSweep / spec.length, 0, 1.05), isPec: true, pecSide: sideSign, pecT: t };
    }, 16, 12, 0.013);
}

function buildPelvicFinGeometry(spec, pel, sideSign) {
    return buildFinBladeGeometry((s, t) => {
        const u = pel.u;
        const x0 = (0.5 - u) * spec.length;
        const z0 = sideSign * (spec.rz(u) * 0.30);
        const tipTaper = 1 - Math.pow(t, 1.4) * 0.82;
        const chord = pel.width * tipTaper * Math.sin(Math.pow(s, 0.72) * Math.PI);
        const x = x0 - 0.13 * t - chord * s;
        const y = pel.y - pel.length * t * 0.78;
        const farTuck = sideSign < 0 ? 0.6 : 1.0;
        const z = z0 + sideSign * farTuck * pel.length * t * 0.48;
        return { x, y, z, u };
    }, 10, 6, 0.01);
}

function buildCaudalFinGeometry(spec) {
    // Embed root slightly into peduncle (u = 0.96) so there is never a hairline seam
    const xBase = (0.5 - 0.96) * spec.length;
    const yBase = spec.yCenter(0.98);
    const span = spec.tailSpan;
    const width = spec.tailWidth;

    if (spec.tailType === "flukes") {
        return buildFinBladeGeometry((s, t) => {
            const zDir = (s - 0.5) * 2;
            const absZ = Math.abs(zDir);
            const notch = smoothstep(0.0, 0.13, absZ);
            const tipTaper = Math.cos(absZ * Math.PI * 0.46);
            const sweep = Math.pow(absZ, 1.25) * width * 0.78;
            const chord = width * (0.25 + 0.75 * tipTaper) * (0.28 + 0.72 * notch);
            const x = xBase - sweep * t - chord * t * 0.85;
            const z = zDir * span * 0.52 * (0.12 + 0.88 * Math.pow(t, 0.72));
            const y = yBase + 0.025 * Math.sin(absZ * Math.PI) * t;
            const u = 0.95 + (xBase - x) / spec.length;
            return { x, y, z, u, isTail: true, tailT: t };
        }, 30, 12, 0.034);
    }

    return buildFinBladeGeometry((s, t) => {
        const yNorm = (s - 0.5) * 2;
        const absY = Math.abs(yNorm);
        let tipExtent = 1.0;
        let sweepBack = 0;
        let lobeScale = 1.0;

        if (spec.tailType === "forked") {
            tipExtent = 0.34 + 0.66 * Math.pow(absY, 1.32);
            sweepBack = absY * width * 0.48;
        } else if (spec.tailType === "notched") {
            tipExtent = 0.60 + 0.40 * Math.pow(absY, 1.18);
            sweepBack = absY * width * 0.28;
        } else if (spec.tailType === "paddle") {
            tipExtent = 0.76 + 0.24 * Math.cos(yNorm * Math.PI * 0.5);
            sweepBack = -0.05 * (1 - absY);
        } else if (spec.tailType === "lunate") {
            tipExtent = 0.22 + 0.78 * Math.pow(absY, 1.6);
            sweepBack = Math.pow(absY, 1.38) * width * 0.88;
        } else if (spec.tailType === "heterocercal") {
            lobeScale = yNorm >= 0 ? 1.28 : 0.78;
            tipExtent = 0.34 + 0.66 * Math.pow(absY, 1.22);
            sweepBack = (yNorm >= 0 ? 1.16 : 0.72) * absY * width * 0.64;
        }

        const x = xBase - sweepBack * t - width * tipExtent * t * 0.68;
        const y = yBase + yNorm * lobeScale * span * (0.14 + 0.86 * Math.pow(t, 0.65));
        const u = 0.96 + (xBase - x) / spec.length;
        return { x, y, z: 0, u, isTail: true, tailT: t };
    }, 28, 12, 0.015);
}

function buildAnimalGroup(spec, paletteName) {
    const palette = PALETTE_DEFS[paletteName];
    const group = new THREE.Group();
    const { colorTex, bumpTex } = createSkinTextures(spec, palette);

    const bodyMat = new THREE.MeshStandardMaterial({
        map: colorTex,
        bumpMap: bumpTex,
        bumpScale: spec.pattern === "whale" ? 0.014 : 0.008,
        roughness: spec.pattern === "shark" ? 0.48 : spec.pattern === "whale" ? 0.56 : 0.30,
        metalness: spec.pattern === "shark" || spec.pattern === "whale" ? 0.08 : 0.22
    });
    const finMat = createFinMaterial(palette, false);
    const tailMat = createFinMaterial(palette, true);

    const animatedMeshes = [];

    const bodyGeo = buildBodyGeometry(spec);
    const bodyMesh = new THREE.Mesh(bodyGeo, bodyMat);
    group.add(bodyMesh);
    animatedMeshes.push(bodyMesh);

    const tailGeo = buildCaudalFinGeometry(spec);
    const tailMesh = new THREE.Mesh(tailGeo, tailMat);
    group.add(tailMesh);
    animatedMeshes.push(tailMesh);

    for (const d of spec.dorsal ?? []) {
        const geo = buildDorsalFinGeometry(spec, d);
        const mesh = new THREE.Mesh(geo, finMat);
        group.add(mesh);
        animatedMeshes.push(mesh);
    }

    if (spec.finlets) {
        const f = spec.finlets;
        for (let i = 0; i < f.count; i++) {
            const fu = lerp(f.uStart, f.uEnd, i / Math.max(1, f.count - 1));
            const df = buildDorsalFinGeometry(spec, { uStart: fu - 0.015, uEnd: fu + 0.015, height: f.height, sweep: 0.03 });
            const dm = new THREE.Mesh(df, finMat);
            group.add(dm);
            animatedMeshes.push(dm);
            const af = buildAnalFinGeometry(spec, { uStart: fu - 0.015, uEnd: fu + 0.015, height: f.height * 0.9 });
            const am = new THREE.Mesh(af, finMat);
            group.add(am);
            animatedMeshes.push(am);
        }
    }

    if (spec.anal) {
        const geo = buildAnalFinGeometry(spec, spec.anal);
        const mesh = new THREE.Mesh(geo, finMat);
        group.add(mesh);
        animatedMeshes.push(mesh);
    }

    if (spec.pectoral) {
        for (const side of [1, -1]) {
            const geo = buildPectoralFinGeometry(spec, spec.pectoral, side);
            const mesh = new THREE.Mesh(geo, finMat);
            group.add(mesh);
            animatedMeshes.push(mesh);
        }
    }

    if (spec.pelvic) {
        for (const side of [1, -1]) {
            const geo = buildPelvicFinGeometry(spec, spec.pelvic, side);
            const mesh = new THREE.Mesh(geo, finMat);
            group.add(mesh);
            animatedMeshes.push(mesh);
        }
    }

    // Flush-inset glossy eye on camera-facing flank (and subtle opposite eye inside silhouette)
    if (spec.eye) {
        const eu = spec.eye.u;
        const ex = (0.5 - eu) * spec.length;
        const ey = spec.yCenter(eu) + spec.eye.y;
        const rEye = Math.min(spec.eye.r, spec.rz(eu) * 0.45);
        const ez = spec.rz(eu) * 0.86;
        const eyeGeo = new THREE.SphereGeometry(rEye, 16, 12);
        const irisMat = new THREE.MeshStandardMaterial({
            color: 0x050a0c,
            emissive: new THREE.Color(palette.iris),
            emissiveIntensity: 0.14,
            roughness: 0.08,
            metalness: 0.35
        });
        const pupilGeo = new THREE.SphereGeometry(rEye * 0.60, 12, 10);
        const pupilMat = new THREE.MeshStandardMaterial({ color: 0x020406, roughness: 0.04, metalness: 0.1 });

        for (const side of [1, -1]) {
            const eyeGroup = new THREE.Group();
            const baseZ = side * ez;
            eyeGroup.userData.basePos = { x: ex, y: ey, z: baseZ, u: eu };
            const outer = new THREE.Mesh(eyeGeo, irisMat);
            const pupil = new THREE.Mesh(pupilGeo, pupilMat);
            pupil.position.z = side * rEye * 0.42;
            eyeGroup.add(outer, pupil);
            group.add(eyeGroup);
            animatedMeshes.push(eyeGroup);
        }
    }

    return { group, animatedMeshes };
}

function applySwimKinematics(spec, animatedMeshes, phase) {
    const isVertical = spec.waveMode === "vertical";
    const amp = spec.waveAmp;
    const freq = spec.waveFreq;

    const spineOffset = (u) => {
        const clampedU = Math.max(0, u);
        const env = clampedU < 0.25
            ? (spec.headYaw ?? spec.headPitch ?? 0.02) * (1 - clampedU / 0.25) - 0.03 * (clampedU / 0.25)
            : Math.pow((clampedU - 0.20) / 0.80, 1.75) * amp;
        const flexExtra = u > 1.0 ? (u - 1.0) * 1.85 : 0;
        return env * Math.sin(freq * clampedU - phase + flexExtra);
    };

    const bodyRoll = (spec.rollAmp ?? 0) * Math.sin(-phase + 0.5);

    for (const item of animatedMeshes) {
        if (item.isGroup && item.userData.basePos) {
            const bp = item.userData.basePos;
            const d = spineOffset(bp.u);
            if (isVertical) item.position.set(bp.x, bp.y + d, bp.z);
            else item.position.set(bp.x, bp.y, bp.z + d);
            continue;
        }
        const geo = item.geometry;
        if (!geo?.userData?.baseCoords) continue;
        const coords = geo.userData.baseCoords;
        const posAttr = geo.attributes.position;
        for (let i = 0; i < coords.length; i++) {
            const c = coords[i];
            const d = spineOffset(c.u);
            let x = c.x;
            let y = c.y;
            let z = c.z;
            if (isVertical) {
                y += d;
                x -= Math.abs(d) * 0.08 * clamp(c.u, 0, 1);
                if (c.isPec) y += Math.sin(phase - 0.8) * 0.045 * (c.pecT ?? 0);
            } else {
                z += d;
                if (bodyRoll !== 0) {
                    const r = bodyRoll * clamp(1 - c.u * 0.5, 0.2, 1);
                    const cosR = Math.cos(r);
                    const sinR = Math.sin(r);
                    const ry = y * cosR - z * sinR;
                    const rz = y * sinR + z * cosR;
                    y = ry; z = rz;
                }
                if (c.isPec) {
                    const flutter = Math.sin(phase + (c.pecSide > 0 ? 0 : Math.PI * 0.15)) * 0.035 * (c.pecT ?? 0);
                    y += flutter;
                    x -= Math.cos(phase) * 0.02 * (c.pecT ?? 0);
                }
            }
            posAttr.setXYZ(i, x, y, z);
        }
        posAttr.needsUpdate = true;
        geo.computeVertexNormals();
    }
}

function measureNdcBounds(spec, animatedMeshes, group, camera) {
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    const projVec = new THREE.Vector3();
    for (let f = 0; f < FRAMES; f++) {
        applySwimKinematics(spec, animatedMeshes, (f / FRAMES) * Math.PI * 2);
        group.updateMatrixWorld(true);
        for (const item of animatedMeshes) {
            if (!item.geometry) continue;
            const pos = item.geometry.attributes.position;
            for (let i = 0; i < pos.count; i++) {
                projVec.fromBufferAttribute(pos, i).applyMatrix4(item.matrixWorld).project(camera);
                minX = Math.min(minX, projVec.x);
                maxX = Math.max(maxX, projVec.x);
                minY = Math.min(minY, projVec.y);
                maxY = Math.max(maxY, projVec.y);
            }
        }
    }
    return { minX, maxX, minY, maxY };
}

window.bakeSpeciesAtlas = function(kind, paletteName) {
    const spec = SPECIES_SPECS[kind];
    const palette = PALETTE_DEFS[paletteName];
    const scene = new THREE.Scene();

    const aspect = FRAME_W / FRAME_H;
    const fovDeg = 24;
    const camera = new THREE.PerspectiveCamera(fovDeg, aspect, 0.1, 50);
    const dist = 5.2;
    const pitch = spec.cameraPitch ?? 0.16;
    const yaw = spec.cameraYaw ?? 0.09;
    camera.position.set(
        dist * Math.sin(yaw) * Math.cos(pitch),
        dist * Math.sin(pitch),
        dist * Math.cos(yaw) * Math.cos(pitch)
    );
    camera.lookAt(0, 0, 0);
    camera.updateMatrixWorld(true);

    const hemi = new THREE.HemisphereLight(0x9beeff, 0x1e5768, 1.35);
    scene.add(hemi);

    const sunKey = new THREE.DirectionalLight(0xeefcff, 2.35);
    sunKey.position.set(1.8, 4.2, 2.6);
    scene.add(sunKey);

    const rimLight = new THREE.DirectionalLight(new THREE.Color(palette.rim), 1.45);
    rimLight.position.set(-1.5, 2.4, -3.2);
    scene.add(rimLight);

    const bellyBounce = new THREE.DirectionalLight(0x4ba0b8, 0.95);
    bellyBounce.position.set(0.4, -3.2, 2.0);
    scene.add(bellyBounce);

    const { group, animatedMeshes } = buildAnimalGroup(spec, paletteName);
    scene.add(group);

    // Iteratively fit & center group across all 12 frames so zero pixels touch frame edges
    const halfViewH = dist * Math.tan(THREE.MathUtils.degToRad(fovDeg * 0.5));
    const halfViewW = halfViewH * aspect;
    for (let iter = 0; iter < 3; iter++) {
        const b = measureNdcBounds(spec, animatedMeshes, group, camera);
        const cx = (b.minX + b.maxX) * 0.5;
        const cy = (b.minY + b.maxY) * 0.5;
        group.position.x -= cx * halfViewW;
        group.position.y -= cy * halfViewH;
        const spanX = Math.max(0.05, b.maxX - b.minX);
        const spanY = Math.max(0.05, b.maxY - b.minY);
        const factor = Math.min(1.66 / spanX, 1.56 / spanY);
        group.scale.multiplyScalar(factor);
        group.position.multiplyScalar(factor);
    }

    atlasCtx.clearRect(0, 0, atlasCanvas.width, atlasCanvas.height);

    for (let f = 0; f < FRAMES; f++) {
        applySwimKinematics(spec, animatedMeshes, (f / FRAMES) * Math.PI * 2);
        renderer.render(scene, camera);

        frameCtx.clearRect(0, 0, FRAME_W, FRAME_H);
        frameCtx.imageSmoothingEnabled = true;
        frameCtx.imageSmoothingQuality = "high";
        frameCtx.drawImage(renderer.domElement, 0, 0, RENDER_W, RENDER_H, 0, 0, FRAME_W, FRAME_H);

        const col = f % COLS;
        const row = Math.floor(f / COLS);
        atlasCtx.drawImage(frameCanvas, col * FRAME_W, row * FRAME_H);
    }

    const img = atlasCtx.getImageData(0, 0, atlasCanvas.width, atlasCanvas.height);
    const data = img.data;
    let bMinX = FRAME_W, bMaxX = -1, bMinY = FRAME_H, bMaxY = -1;
    for (let f = 0; f < FRAMES; f++) {
        const col = f % COLS;
        const row = Math.floor(f / COLS);
        const ox = col * FRAME_W;
        const oy = row * FRAME_H;
        for (let y = 0; y < FRAME_H; y++) {
            const py = oy + y;
            for (let x = 0; x < FRAME_W; x++) {
                const px = ox + x;
                const a = data[(py * atlasCanvas.width + px) * 4 + 3];
                if (a > 8) {
                    if (x < bMinX) bMinX = x;
                    if (x > bMaxX) bMaxX = x;
                    if (y < bMinY) bMinY = y;
                    if (y > bMaxY) bMaxY = y;
                }
            }
        }
    }

    group.traverse(obj => {
        if (obj.geometry) obj.geometry.dispose();
        if (obj.material) {
            if (obj.material.map) obj.material.map.dispose();
            if (obj.material.bumpMap) obj.material.bumpMap.dispose();
            obj.material.dispose();
        }
    });

    const minXRatio = bMinX / FRAME_W;
    const maxXRatio = (bMaxX + 1) / FRAME_W;
    const widthRatio = (bMaxX - bMinX + 1) / FRAME_W;
    const heightRatio = (bMaxY - bMinY + 1) / FRAME_H;

    return {
        dataUrl: atlasCanvas.toDataURL("image/png"),
        bounds: { widthRatio, heightRatio, minXRatio, maxXRatio }
    };
};

window.__bakerReady = true;
</script>
</body>
</html>`;
}

async function main() {
    await mkdir(outputDir, { recursive: true });
    const threeCode = await readFile(threePath);
    const html = buildBakeHtml();

    const server = http.createServer((req, res) => {
        const path = new URL(req.url, "http://localhost").pathname;
        if (path === "/three.module.js") {
            res.writeHead(200, { "Content-Type": "text/javascript" }).end(threeCode);
            return;
        }
        res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" }).end(html);
    });

    await new Promise((resolveListen) => server.listen(0, "127.0.0.1", resolveListen));
    const { port } = server.address();
    const browser = await chromium.launch({
        channel: "msedge",
        headless: true,
        args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-webgl", "--ignore-gpu-blocklist"]
    });

    try {
        const page = await browser.newPage({ viewport: { width: 1024, height: 512 } });
        page.on("pageerror", (err) => console.error("[Baker pageerror]", err));
        await page.goto(`http://127.0.0.1:${port}/`);
        await page.waitForFunction(() => window.__bakerReady === true);

        const manifest = {
            version: 5,
            frameWidth: FRAME_WIDTH,
            frameHeight: FRAME_HEIGHT,
            framesPerAnimation: FRAMES,
            atlas: { columns: COLS, rows: ROWS },
            direction: "right; flip horizontally for left",
            animations: {}
        };

        for (const species of SPECIES_CONFIG) {
            for (const palette of PALETTES) {
                const key = `${species.kind}_${palette}`;
                const filename = `atlas_${key}.png`;
                const result = await page.evaluate(
                    ({ kind, pal }) => window.bakeSpeciesAtlas(kind, pal),
                    { kind: species.kind, pal: palette }
                );
                const base64 = result.dataUrl.replace(/^data:image\/png;base64,/, "");
                const outFile = resolve(outputDir, filename);
                const buffer = Buffer.from(base64, "base64");
                for (let attempt = 0; attempt < 4; attempt++) {
                    try {
                        await writeFile(outFile, buffer);
                        break;
                    } catch (err) {
                        if (attempt === 3) throw err;
                        await new Promise(r => setTimeout(r, 150 * (attempt + 1)));
                    }
                }
                manifest.animations[key] = {
                    atlas: filename,
                    fps: species.fps,
                    frameCount: FRAMES,
                    kind: species.kind,
                    bounds: result.bounds
                };
                console.log(
                    `Baked ${filename} (fps=${species.fps}, w=${result.bounds.widthRatio.toFixed(3)}, h=${result.bounds.heightRatio.toFixed(3)}, x=[${result.bounds.minXRatio.toFixed(3)},${result.bounds.maxXRatio.toFixed(3)}])`
                );
            }
        }

        await writeFile(resolve(outputDir, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n", "utf8");
        console.log("Updated manifest.json (version 5).");
    } finally {
        await browser.close();
        server.close();
    }
}

main().catch((err) => {
    console.error(err);
    process.exit(1);
});
