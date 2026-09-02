/**
 * mammoth ships a browser bundle with no type declarations. We use exactly two
 * of its functions, so declaring those is preferable to pulling in `any`.
 */
declare module "mammoth/mammoth.browser" {
  interface MammothResult {
    value: string;
    messages: { type?: string; message: string }[];
  }
  interface MammothInput {
    arrayBuffer: ArrayBuffer;
  }
  const mammoth: {
    extractRawText(input: MammothInput): Promise<MammothResult>;
    convertToHtml(input: MammothInput): Promise<MammothResult>;
  };
  export default mammoth;
}
