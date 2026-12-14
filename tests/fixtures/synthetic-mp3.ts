const bitrateIndices = { 32: 1, 192: 11, 320: 14 } as const;

// Silence with independent MPEG-1 Layer III frames and no embedded personal audio.
export function silentMp3(seconds: number, bitrate: keyof typeof bitrateIndices = 32, stereoVbr = false): Uint8Array<ArrayBuffer> {
  const frameSize = Math.floor(144_000 * bitrate / 44_100);
  const frames = Math.ceil(seconds * 44_100 / 1152);
  if (stereoVbr) {
    const lowerSize = Math.floor(144_000 * 192 / 44_100);
    const buffer = new Uint8Array(Math.ceil(frames / 2) * frameSize + Math.floor(frames / 2) * lowerSize);
    let offset = 0;
    for (let index = 0; index < frames; index += 1) {
      const alternate = index % 2 === 1;
      buffer.set([0xff, 0xfb, bitrateIndices[alternate ? 192 : bitrate] << 4, 0x00], offset);
      offset += alternate ? lowerSize : frameSize;
    }
    const xing = new DataView(buffer.buffer, 36, 16);
    xing.setUint32(0, 0x58696e67); // "Xing"
    xing.setUint32(4, 3); // Frame count and byte count.
    xing.setUint32(8, frames);
    xing.setUint32(12, buffer.length);
    return buffer;
  }
  const buffer = new Uint8Array(frameSize * frames);
  const header = [0xff, 0xfb, bitrateIndices[bitrate] << 4, 0xc0];
  for (let offset = 0; offset < buffer.length; offset += frameSize) buffer.set(header, offset);
  return buffer;
}
