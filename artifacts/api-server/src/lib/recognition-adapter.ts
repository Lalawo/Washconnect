export type RecognitionSource = "demo" | "manual";

export type RecognitionInput = {
  rawPlate: string;
  confidence: number;
  source: RecognitionSource;
};

export type RecognitionOutput = {
  providerCode: "demo-input";
  providerLabel: string;
  recognizedPlate: string;
  normalizedPlate: string;
  confidence: number;
  demoOnly: true;
  payload: {
    adapterLabel: string;
    demoOnly: true;
    input: { confidence: number };
  };
};

function normalizePlate(value: string): string {
  return value.trim().toUpperCase().replace(/\s+/g, " ");
}

function plateKey(value: string): string {
  return value.toUpperCase().replace(/[^A-Z0-9]/g, "");
}

/**
 * Provider-neutral development adapter. It records user-entered values only;
 * it does not connect to cameras, hardware, or an AI recognition service.
 */
export function recognizePlate(input: RecognitionInput): RecognitionOutput {
  const recognizedPlate = normalizePlate(input.rawPlate);
  const label = input.source === "demo"
    ? "ANPR mô phỏng — không kết nối camera/AI thật"
    : "Nhập biển số thủ công — chưa qua hệ thống nhận dạng";

  return {
    providerCode: "demo-input",
    providerLabel: label,
    recognizedPlate,
    normalizedPlate: plateKey(recognizedPlate),
    confidence: input.confidence,
    demoOnly: true,
    payload: {
      adapterLabel: label,
      demoOnly: true,
      input: { confidence: input.confidence },
    },
  };
}
