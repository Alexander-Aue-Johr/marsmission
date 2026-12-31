const peakLevel = 10 ** (-1 / 20); // −1 dBFS before distance attenuation
const levelUnderRadio = 10 ** (-18 / 20);

// Each decoded ring belongs to this scene. Scale both channels by the same
// amount so the stereo balance survives normalization.
export function normalizeRing(buffer) {
  const channels = Array.from(
    { length: buffer.numberOfChannels },
    (_, index) => buffer.getChannelData(index)
  );
  let peak = 0;
  for (const channel of channels) {
    for (const sample of channel) {
      peak = Math.max(peak, Math.abs(sample));
    }
  }
  if (peak === 0) return buffer;

  const scale = peakLevel / peak;
  for (const channel of channels) {
    for (let i = 0; i < channel.length; i++) {
      channel[i] *= scale;
    }
  }
  return buffer;
}

export function createRingMix(output) {
  const { context } = output;
  const bus = context.createGain();
  bus.connect(output);

  function followRadio(radio) {
    // Wait for audible playback. A play request can stall or be rejected.
    radio.addEventListener('playing', () => {
      bus.gain.setTargetAtTime(levelUnderRadio, context.currentTime, 0.015);
    });
    const restore = () => bus.gain.setTargetAtTime(1, context.currentTime, 0.08);
    for (const event of ['pause', 'ended', 'waiting', 'emptied', 'error']) {
      radio.addEventListener(event, restore);
    }
  }

  return { bus, followRadio };
}
