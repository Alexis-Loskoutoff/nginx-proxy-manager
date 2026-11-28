/**
 * Regression test: writing a custom certificate must never log its private key.
 *
 * Logs go to docker logs, /data/logs/backend.log and the admin Logs viewer, none of which
 * are meant to hold secrets.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import { before, describe, it, mock } from "node:test";
import { ssl as logger } from "../logger.js";

const KEYS_FILE = "/data/keys.json";
const KEY_MARKER = "TEST-ONLY-FAKE-PRIVATE-KEY";
const CERTIFICATE_KEY = `-----BEGIN PRIVATE KEY-----\n${KEY_MARKER}\n-----END PRIVATE KEY-----`;

describe("writeCustomCert", () => {
	let internalCertificate;

	before(async () => {
		// Importing the module loads the config, which reads /data/keys.json (or generates it)
		// and exits if it can't. Serve a dummy keys file during the import so /data isn't needed.
		const { existsSync, readFileSync } = fs;
		mock.method(fs, "existsSync", (file, ...rest) => file === KEYS_FILE || existsSync(file, ...rest));
		mock.method(fs, "readFileSync", (file, ...rest) => (file === KEYS_FILE ? "{}" : readFileSync(file, ...rest)));
		({ default: internalCertificate } = await import("../internal/certificate.js"));
		mock.restoreAll();
	});

	it("does not log the private key", async (t) => {
		const logged = [];
		for (const method of ["info", "warn", "error", "debug", "success"]) {
			t.mock.method(logger, method, (...args) => logged.push(args));
		}
		// Keep the test off the disk
		const written = {};
		t.mock.method(fs, "existsSync", () => true);
		t.mock.method(fs, "writeFile", (file, data, cb) => {
			written[file] = data;
			cb(null);
		});

		await internalCertificate.writeCustomCert({
			id: 1,
			provider: "other",
			meta: { certificate: "TEST-ONLY-FAKE-CERTIFICATE", certificate_key: CERTIFICATE_KEY },
		});

		// The key is still written where nginx expects it
		assert.equal(written["/data/custom_ssl/npm-1/privkey.pem"], CERTIFICATE_KEY);
		assert.ok(logged.length > 0, "expected writeCustomCert to log something");
		assert.ok(!JSON.stringify(logged).includes(KEY_MARKER), "private key found in the logs");
	});
});
