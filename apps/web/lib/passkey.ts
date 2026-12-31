/** Runs a passkey prompt and turns browser errors into plain words. */
export async function passkeyStep<T>(prompt: () => Promise<T>): Promise<T> {
  if (!window.PublicKeyCredential) {
    throw new Error("This browser cannot use passkeys. Open the page in Chrome, Edge or Safari.");
  }
  try {
    return await prompt();
  } catch (error) {
    if (error instanceof Error && ["NotAllowedError", "AbortError"].includes(error.name)) {
      throw new Error("The passkey step was cancelled or took too long. Try again.");
    }
    throw new Error("Your device could not use a passkey here. Turn on its screen lock and try again.");
  }
}
