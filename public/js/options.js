// The choices the add-a-pet form offers, coded as the wait model expects them.
// Shared by the browser form and the Worker's validation.

export const BREEDS = {
  1: [
    [307, "Mixed breed"], [141, "Labrador Retriever"], [205, "Shih Tzu"], [179, "Poodle"], [218, "Terrier"],
    [109, "Golden Retriever"], [103, "German Shepherd"], [20, "Beagle"], [213, "Spitz"], [189, "Rottweiler"],
    [195, "Schnauzer"], [152, "Miniature Pinscher"],
  ],
  2: [
    [266, "Domestic Short Hair"], [265, "Domestic Medium Hair"], [264, "Domestic Long Hair"], [299, "Tabby"],
    [292, "Siamese"], [285, "Persian"], [254, "Calico"], [243, "American Shorthair"], [283, "Oriental Short Hair"],
    [247, "Bengal"], [306, "Tuxedo"], [303, "Tortoiseshell"],
  ],
};

export const COLORS = [[1, "Black"], [2, "Brown"], [3, "Golden"], [4, "Yellow"], [5, "Cream"], [6, "Gray"], [7, "White"]];

export const STATES = [
  [41336, "Johor"], [41325, "Kedah"], [41367, "Kelantan"], [41401, "Kuala Lumpur"], [41415, "Labuan"],
  [41324, "Melaka"], [41332, "Negeri Sembilan"], [41335, "Pahang"], [41330, "Perak"], [41380, "Perlis"],
  [41327, "Pulau Pinang"], [41345, "Sabah"], [41342, "Sarawak"], [41326, "Selangor"], [41361, "Terengganu"],
];

const yesNoUnsure = [[1, "Yes"], [2, "No"], [3, "Not sure"]];

export const CHOICES = {
  Type: [[1, "Dog"], [2, "Cat"]],
  Gender: [[1, "Male"], [2, "Female"], [3, "A group, mixed"]],
  MaturitySize: [[1, "Small"], [2, "Medium"], [3, "Large"], [4, "Extra large"]],
  FurLength: [[1, "Short"], [2, "Medium"], [3, "Long"]],
  Vaccinated: yesNoUnsure,
  Dewormed: yesNoUnsure,
  Sterilized: yesNoUnsure,
  Health: [[1, "Healthy"], [2, "Minor injury"], [3, "Serious injury"]],
};

// Inclusive integer ranges, matching what the training data holds.
export const RANGES = {
  Age: [0, 255], Quantity: [1, 20], Fee: [0, 3000], PhotoAmt: [0, 30], VideoAmt: [0, 8], DailyCost: [1, 200],
};

export const LIMITS = { Name: 60, Description: 4000, Shelter: 80 };

// Checks a submitted form. Returns { ok: true, form } with numbers coerced, or { ok: false, error }.
export function validatePet(input) {
  const form = {};
  const int = (key, ok) => {
    const v = Number(input[key]);
    if (!Number.isInteger(v) || !ok(v)) throw new Error(`${key} is not valid`);
    form[key] = v;
  };
  const text = (key, max, required) => {
    const v = String(input[key] ?? "").trim();
    if (required && v === "") throw new Error(`${key} is required`);
    if (v.length > max) throw new Error(`${key} is longer than ${max} characters`);
    form[key] = v;
  };
  try {
    for (const [key, options] of Object.entries(CHOICES)) int(key, (v) => options.some(([c]) => c === v));
    for (const [key, [lo, hi]] of Object.entries(RANGES)) int(key, (v) => v >= lo && v <= hi);
    int("Breed1", (v) => BREEDS[form.Type].some(([c]) => c === v));
    int("Breed2", (v) => v === 0 || BREEDS[form.Type].some(([c]) => c === v));
    int("Color1", (v) => COLORS.some(([c]) => c === v));
    int("Color2", (v) => v === 0 || COLORS.some(([c]) => c === v));
    int("Color3", (v) => v === 0 || COLORS.some(([c]) => c === v));
    int("State", (v) => STATES.some(([c]) => c === v));
    text("Name", LIMITS.Name, true);
    text("Description", LIMITS.Description, false);
    text("Shelter", LIMITS.Shelter, true);
  } catch (e) {
    return { ok: false, error: e.message };
  }
  return { ok: true, form };
}
