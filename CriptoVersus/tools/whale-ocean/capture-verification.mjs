import { spawn, spawnSync } from "node:child_process";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(__dirname, "../..");
const artifactDir = "C:\\Users\\PCMasterSound\\.gemini\\antigravity\\brain\\14cfb5e7-132f-4229-8d1e-0226f0822288";
const PORT = 4299;
const BASE_URL = `http://127.0.0.1:${PORT}/js/whale-ocean/sandbox/index.html`;

async function waitForServer(url, timeoutMs = 10_000) {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
        try {
            const res = await fetch(url);
            if (res.ok) return;
        } catch { /* retry */ }
        await new Promise(r => setTimeout(r, 150));
    }
    throw new Error(`Timed out waiting for ${url}`);
}

async function recordClip(page, framesDir, outWebm, durationMs, fps = 20) {
    await rm(framesDir, { recursive: true, force: true });
    await mkdir(framesDir, { recursive: true });
    const interval = Math.round(1000 / fps);
    const totalFrames = Math.max(10, Math.round(durationMs / interval));
    for (let i = 0; i < totalFrames; i++) {
        const framePath = resolve(framesDir, `frame_${String(i).padStart(4, "0")}.png`);
        const t0 = Date.now();
        await page.screenshot({ path: framePath });
        const spent = Date.now() - t0;
        if (spent < interval) await new Promise(r => setTimeout(r, interval - spent));
    }
    const res = spawnSync("ffmpeg", [
        "-y",
        "-framerate", String(fps),
        "-i", resolve(framesDir, "frame_%04d.png"),
        "-c:v", "libvpx-vp9",
        "-b:v", "1800k",
        "-pix_fmt", "yuv420p",
        outWebm
    ], { stdio: "pipe" });
    await rm(framesDir, { recursive: true, force: true });
    if (res.status !== 0) {
        throw new Error(`ffmpeg failed: ${res.stderr?.toString()}`);
    }
}

async function main() {
    await mkdir(artifactDir, { recursive: true });
    const scratchDir = resolve(artifactDir, "scratch");
    await mkdir(scratchDir, { recursive: true });

    const server = spawn("node", ["tools/whale-ocean/serve-tests.mjs"], {
        cwd: repoRoot,
        env: { ...process.env, WHALE_OCEAN_TEST_PORT: String(PORT) },
        stdio: "ignore"
    });

    const browser = await chromium.launch({
        channel: "msedge",
        headless: true,
        args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-webgl", "--ignore-gpu-blocklist"]
    });

    try {
        await waitForServer(BASE_URL);

        const ctx = await browser.newContext({ viewport: { width: 1440, height: 860 } });
        const page = await ctx.newPage();
        const errors = [];
        page.on("pageerror", err => errors.push(String(err)));

        await page.goto(BASE_URL);
        await page.waitForFunction(() => window.woSandboxReady === true);
        await page.waitForTimeout(1800);

        // 1. All 5 categories screenshot + short swim cycle video
        await page.screenshot({ path: resolve(artifactDir, "sandbox_all5_v5.png") });
        await recordClip(
            page,
            resolve(scratchDir, "frames_all5"),
            resolve(artifactDir, "whale_ocean_all5_swim.webm"),
            4000,
            16
        );

        // 2. Compare Before (v4) vs After (v5) screenshot + video
        await page.evaluate(() => window.woSandbox.setMode("compare"));
        await page.waitForTimeout(2000);
        await page.screenshot({ path: resolve(artifactDir, "sandbox_compare_v4_vs_v5.png") });
        await recordClip(
            page,
            resolve(scratchDir, "frames_compare"),
            resolve(artifactDir, "whale_ocean_compare_v4_vs_v5.webm"),
            3600,
            16
        );

        // 3. Individual close-ups (Shark, Whale, Grouper, Sardine) + video
        await page.evaluate(() => window.woSandbox.inspectSpecies("shark", "left", "buy", 1.75));
        await page.waitForTimeout(1500);
        await page.screenshot({ path: resolve(artifactDir, "sandbox_closeup_shark_v5.png") });
        await recordClip(
            page,
            resolve(scratchDir, "frames_shark"),
            resolve(artifactDir, "whale_ocean_shark_swim.webm"),
            3200,
            16
        );

        await page.evaluate(() => window.woSandbox.inspectSpecies("whale", "right", "sell", 1.65));
        await page.waitForTimeout(1600);
        await page.screenshot({ path: resolve(artifactDir, "sandbox_closeup_whale_v5.png") });
        await recordClip(
            page,
            resolve(scratchDir, "frames_whale"),
            resolve(artifactDir, "whale_ocean_whale_swim.webm"),
            3600,
            16
        );

        await page.evaluate(() => window.woSandbox.inspectSpecies("grouper", "left", "buy", 1.75));
        await page.waitForTimeout(1400);
        await page.screenshot({ path: resolve(artifactDir, "sandbox_closeup_grouper_v5.png") });

        // 4. Activity stream screenshot
        await page.evaluate(() => window.woSandbox.setMode("activity"));
        await page.waitForTimeout(1800);
        await page.screenshot({ path: resolve(artifactDir, "sandbox_activity_v5.png") });

        // 5. Performance benchmark v4 vs v5
        const benchmark = [];
        for (const asset of ["v4", "v5"]) {
            await page.evaluate(v => window.woSandbox.setAssetVersion(v), asset);
            for (const scenario of [
                { mode: "all5", quality: "High" },
                { mode: "stress", quality: "High" },
                { mode: "stress", quality: "Medium" },
                { mode: "stress", quality: "Low" }
            ]) {
                await page.evaluate(async s => {
                    await window.woSandbox.setQuality(s.quality);
                    await window.woSandbox.setMode(s.mode);
                }, scenario);
                await page.waitForTimeout(3000);
                const metrics = await page.evaluate(() => window.woSandbox.getMetrics().primary);
                benchmark.push({ asset, ...scenario, ...metrics });
            }
        }

        await ctx.close();
        await writeFile(resolve(scratchDir, "benchmark.json"), JSON.stringify({ errors, benchmark }, null, 2));
        console.log(JSON.stringify({ errors, benchmark }, null, 2));
        if (errors.length > 0) process.exitCode = 1;
    } finally {
        await browser.close();
        server.kill();
    }
}

main().catch(err => {
    console.error(err);
    process.exit(1);
});
