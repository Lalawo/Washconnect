import test from "node:test";
import assert from "node:assert/strict";
import {
  parseWebhook,
  sepaySignature,
  verifyWebhook,
  visitIdFromTransferContent,
} from "./bankWebhooks.ts";

// Official sample from github.com/CassoHQ/casso-webhook-v2-verify-signature (python.py / golang.go).
const cassoBody = {
  error: 0,
  data: {
    id: 0,
    reference: "MA_GIAO_DICH_THU_NGHIEM",
    description: "giao dich thu nghiem",
    amount: 599000,
    runningBalance: 25000000,
    transactionDateTime: "2024-10-03 15:06:37",
    accountNumber: "88888888",
    bankName: "VPBank",
    bankAbbreviation: "VPB",
    virtualAccountNumber: "",
    virtualAccountName: "",
    counterAccountName: "NGUYEN VAN A",
    counterAccountNumber: "8888888888",
    counterAccountBankId: "970415",
    counterAccountBankName: "VietinBank",
  },
};
const cassoKey = "mgExMrjj4i7a1p8Cs6LmFbpCd8lbw4sSX4LZXPag7TKazeIogtR90tvWYTkwQbvs";
const cassoHeader = "t=1727948258788,v1=ed0a4bd2e826d5cb69988cdb141e6c1a080e21f3b57eb72cd78192220042b9e7dde0868fc667faea8e224900fa7904e7c88dfa098032fb2d6b6996856e8b7ff3";

test("Casso V2 signature matches the official sample and rejects tampering", () => {
  const secrets = { cassoSecret: cassoKey };
  assert.equal(verifyWebhook("casso", { headers: { "x-casso-signature": cassoHeader }, body: cassoBody }, secrets, { checkTimestamp: false }), true);
  const tampered = structuredClone(cassoBody);
  tampered.data.amount = 1;
  assert.equal(verifyWebhook("casso", { headers: { "x-casso-signature": cassoHeader }, body: tampered }, secrets, { checkTimestamp: false }), false);
  assert.equal(verifyWebhook("casso", { headers: { "x-casso-signature": cassoHeader }, body: cassoBody }, secrets), false, "old timestamp is rejected");
  assert.equal(verifyWebhook("casso", { headers: {}, body: cassoBody }, secrets), false);
});

test("Casso payload is normalised", () => {
  const [transfer] = parseWebhook("casso", cassoBody);
  assert.equal(transfer.providerTransactionId, "0");
  assert.equal(transfer.amount, 599000);
  assert.equal(transfer.accountNumber, "88888888");
  assert.equal(transfer.direction, "in");
  assert.equal(transfer.transferredAt.toISOString(), "2024-10-03T08:06:37.000Z");
});

const sepayBody = {
  id: 92704,
  gateway: "Vietcombank",
  transactionDate: "2024-07-02 11:08:33",
  accountNumber: "1017588888",
  subAccount: "",
  code: null,
  content: "NGUYEN VAN A chuyen tien WC123",
  transferType: "in",
  description: "",
  transferAmount: 50000,
  accumulated: 0,
  referenceCode: "FT24012345678",
};

test("SePay accepts the configured API key or HMAC signature only", () => {
  const raw = JSON.stringify(sepayBody);
  assert.equal(verifyWebhook("sepay", { headers: { authorization: "Apikey abc123" }, body: sepayBody, rawBody: raw }, { sepayApiKey: "abc123" }), true);
  assert.equal(verifyWebhook("sepay", { headers: { authorization: "Apikey wrong" }, body: sepayBody, rawBody: raw }, { sepayApiKey: "abc123" }), false);
  assert.equal(verifyWebhook("sepay", { headers: {}, body: sepayBody, rawBody: raw }, {}), false, "no secret configured means refuse");
  const now = Date.now();
  const timestamp = String(Math.floor(now / 1000));
  const signature = `sha256=${sepaySignature("s3cret", timestamp, raw)}`;
  assert.equal(verifyWebhook("sepay", { headers: { "x-sepay-signature": signature, "x-sepay-timestamp": timestamp }, body: sepayBody, rawBody: raw, now }, { sepayHmacSecret: "s3cret" }), true);
  assert.equal(verifyWebhook("sepay", { headers: { "x-sepay-signature": signature, "x-sepay-timestamp": timestamp }, body: sepayBody, rawBody: raw + " ", now }, { sepayHmacSecret: "s3cret" }), false);
});

test("SePay payload is normalised", () => {
  const [transfer] = parseWebhook("sepay", sepayBody);
  assert.equal(transfer.providerTransactionId, "92704");
  assert.equal(transfer.amount, 50000);
  assert.equal(transfer.direction, "in");
  assert.equal(visitIdFromTransferContent(transfer.content), 123);
  assert.equal(parseWebhook("sepay", { ...sepayBody, transferType: "out" })[0].direction, "out");
  assert.equal(parseWebhook("sepay", { nope: true }), null);
});

test("visit code is found in typical bank memos", () => {
  assert.equal(visitIdFromTransferContent("WC123"), 123);
  assert.equal(visitIdFromTransferContent("MBVCB.123.wc 45 chuyen tien"), 45);
  assert.equal(visitIdFromTransferContent("NGUYENVANA chuyen tien WC77-FT2401"), 77);
  assert.equal(visitIdFromTransferContent("IBFT WC12 WC13"), null, "ambiguous memo is not guessed");
  assert.equal(visitIdFromTransferContent("chuyen tien an trua"), null);
});
