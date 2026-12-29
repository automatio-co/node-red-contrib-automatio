import js from "@eslint/js";
import globals from "globals";

export default [
	{ ignores: ["node_modules/**"] },
	js.configs.recommended,
	{ languageOptions: { sourceType: "commonjs", globals: globals.node } },
	{ files: ["eslint.config.mjs"], languageOptions: { sourceType: "module" } },
];
