/**
 * AssemblyAI turns speech into words. Shared by the server, the phones and the security policy.
 * We use its European servers, because it says their audio is not used to train its models:
 * https://www.assemblyai.com/docs/data-retention-and-model-training
 */
export const TOKEN_ADDRESS = "https://token.eu.assemblyai.com/v1/token";
export const LIVE_WORDS_ORIGIN = "wss://streaming.eu.assemblyai.com";
export const SPEECH_MODEL = "assemblyai-stt-3-7-realtime";

export const MAX_STORY_SECONDS = 120;
/** A little longer than a Story, so the last words arrive. Sessions are paid for by time. */
export const MAX_SESSION_SECONDS = MAX_STORY_SECONDS + 10;
/** A token can start more than one session until it expires, so it expires quickly. */
export const TOKEN_LIFE_SECONDS = 10;
/** From https://www.assemblyai.com/docs/temporary-tokens. We use only `streaming`. */
export const OTHER_PRODUCTS = ["speech_to_speech", "sync", "dictation", "tts", "llm_gateway"];
