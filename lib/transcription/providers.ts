export const providers = {
  groq: {
    name: "Groq",
    modelId: "whisper-large-v3",
    modelName: "Whisper Large v3",
    keyHeader: "X-Groq-Api-Key",
    keysUrl: "https://console.groq.com/keys",
  },
  elevenlabs: {
    name: "ElevenLabs",
    modelId: "scribe_v3",
    modelName: "Scribe v3",
    keyHeader: "X-ElevenLabs-Api-Key",
    keysUrl: "https://elevenlabs.io/app/api/api-keys",
  },
} as const;

export type TranscriptionProvider = keyof typeof providers;
