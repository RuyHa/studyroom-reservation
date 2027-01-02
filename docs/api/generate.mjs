import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import {
  errorExample,
  parameterValue,
  requests,
  responses,
  serverTime,
  temporalExamples,
} from "./examples.mjs";

const contractUrl = new URL("./contract.json", import.meta.url);
export const outputUrl = new URL("./openapi.json", import.meta.url);
const json = "application/json";

function errorSchema(template, id, status, codes) {
  const schema = structuredClone(template);
  schema.properties.code.enum = codes;
  if (["400", "422"].includes(status)) schema.required.push("fields");
  if (status === "429") schema.required.push("retryAfterSec");
  if (status === "409") {
    const fields = {
      IN_PROGRESS: "retryAfterSec",
      INSUFFICIENT_POINTS: "shortage",
    };
    if (id.startsWith("R")) fields.PASS_CONFLICT = "affectedIds";
    for (const [code, field] of Object.entries(fields)) {
      if (codes.includes(code))
        (schema.allOf ??= []).push({
          if: { properties: { code: { const: code } } },
          then: { required: [field] },
        });
    }
  }
  return schema;
}

function response(template, id, status, description, schema, example) {
  const headers = structuredClone(template);
  headers["X-Request-Id"].example = "sample-" + id + "-" + status;
  headers["X-Server-Time"].example = serverTime(id);
  const result = { description, headers };
  if (status !== "204") {
    assert(schema && example, "Missing JSON response for " + id + " " + status);
    result.content = { [json]: { schema, example } };
  }
  return result;
}

export function generate() {
  const { openapi, info, headers, error, paths, components } = JSON.parse(
    readFileSync(contractUrl, "utf8"),
  );
  // The input lists only the method/path pairs published by the service.
  for (const item of Object.values(paths)) {
    for (const [method, record] of Object.entries(item)) {
      const { success, errors, security, ...op } = record;
      const id = op.operationId;
      for (const p of op.parameters) {
        // Swagger copies examples into the form. Leave optional filters and cursors empty.
        if (!p.required) continue;
        p.example = parameterValue(id, p);
        assert.notEqual(p.example, undefined, id + " " + p.name);
      }
      if (op.requestBody) {
        assert(requests[id], "Missing JSON request for " + id);
        op.requestBody.content[json].example = requests[id];
      }
      op.responses = {
        [success.status]: response(
          headers,
          id,
          success.status,
          op.summary,
          success.schema,
          responses[id],
        ),
      };
      for (const [status, codes] of Object.entries(errors)) {
        const schema = errorSchema(error, id, status, codes);
        const example = errorExample(
          status,
          codes[0],
          id,
          "sample-" + id + "-" + status,
        );
        op.responses[status] = response(
          headers,
          id,
          status,
          codes.join(", "),
          schema,
          example,
        );
      }
      item[method] = { ...op, security };
    }
  }
  const spec = { openapi, info, paths, components };
  temporalExamples(spec);
  return spec;
}

export function render() {
  return JSON.stringify(generate(), null, 2) + "\n";
}

if (
  process.argv[1] &&
  pathToFileURL(process.argv[1]).href === import.meta.url
) {
  writeFileSync(outputUrl, render());
}
