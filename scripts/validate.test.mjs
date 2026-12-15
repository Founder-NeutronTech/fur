// The Worker's form check must accept a good pet and refuse each kind of bad input.
import { validatePet } from "../public/js/options.js";

const good = {
  Name: "Milo", Shelter: "Happy Paws", Type: "1", Age: "6", Breed1: "307", Breed2: "0", Gender: "1", Color1: "1",
  Color2: "0", Color3: "0", MaturitySize: "2", FurLength: "1", Vaccinated: "1", Dewormed: "1", Sterilized: "2",
  Health: "1", Quantity: "1", Fee: "0", State: "41326", PhotoAmt: "3", VideoAmt: "0", DailyCost: "10", Description: "",
};
const bad = {
  "missing name": { Name: " " },
  "cat breed on a dog": { Breed1: "266" },
  "unknown state": { State: "1" },
  "negative age": { Age: "-1" },
  "fractional fee": { Fee: "10.5" },
  "huge daily cost": { DailyCost: "100000" },
  "not a number": { Quantity: "lots" },
  "long description": { Description: "x".repeat(4001) },
};

let failed = 0;
if (!validatePet(good).ok) { console.error("validate: refused a good pet:", validatePet(good).error); failed++; }
for (const [what, change] of Object.entries(bad)) {
  if (validatePet({ ...good, ...change }).ok) { console.error(`validate: accepted ${what}`); failed++; }
}
console.log(`validate: ${1 + Object.keys(bad).length} cases, ${failed} failed`);
process.exit(failed ? 1 : 0);
