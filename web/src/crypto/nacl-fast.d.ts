declare const nacl: {
  box: {
    keyPair: (() => { publicKey: Uint8Array; secretKey: Uint8Array }) & {
      fromSecretKey: (sk: Uint8Array) => {
        publicKey: Uint8Array;
        secretKey: Uint8Array;
      };
    };
    (
      msg: Uint8Array,
      nonce: Uint8Array,
      pk: Uint8Array,
      sk: Uint8Array,
    ): Uint8Array;
    open: (
      box: Uint8Array,
      nonce: Uint8Array,
      pk: Uint8Array,
      sk: Uint8Array,
    ) => Uint8Array | null;
    nonceLength: number;
  };
  randomBytes: (n: number) => Uint8Array;
};
export default nacl;
