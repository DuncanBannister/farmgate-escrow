// Command-line entry point. Order commands (open, fund, collect, settle,
// refund) arrive with the transaction builders; for now it reports whether
// the on-chain blueprint is available.
import { bundledBlueprint } from "./blueprint.generated.js";

const validators = bundledBlueprint?.validators.map((v) => v.title) ?? [];
if (validators.length === 0) {
  console.log("No on-chain blueprint yet. Run `just build` at the project root.");
} else {
  console.log(`Blueprint loaded with ${validators.length} validator handlers:`);
  for (const title of validators) console.log(`  ${title}`);
}
