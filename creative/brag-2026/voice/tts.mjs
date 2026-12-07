import { readFileSync, writeFileSync } from "node:fs";
const dir = process.argv[2];
const lines = JSON.parse(readFileSync(dir + "/lines.json", "utf8"));
const out = [];
for (let i = 0; i < lines.length; i++) {
  const r = await fetch("https://api.elevenlabs.io/v1/text-to-speech/NUjosfEayZAdRcDmcHM8?output_format=pcm_24000", {
    method: "POST",
    headers: { "xi-api-key": process.env.ELEVENLABS_API_KEY, "content-type": "application/json" },
    body: JSON.stringify({ text: lines[i], model_id: "eleven_multilingual_v2", voice_settings: { stability: 0.5, similarity_boost: 0.8, style: 0.3, speed: 1.0 } }),
  });
  if (!r.ok) { console.error(i, r.status, (await r.text()).slice(0, 200)); process.exit(1); }
  const pcm = Buffer.from(await r.arrayBuffer());
  writeFileSync(`${dir}/l${i + 1}.pcm`, pcm);
  out.push(+(pcm.length / 48000).toFixed(2));
}
writeFileSync(dir + "/secs.json", JSON.stringify(out));
console.log(out.join(" "), "total", out.reduce((a, b) => a + b, 0).toFixed(1));
