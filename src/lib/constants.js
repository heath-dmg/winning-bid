// Fallback state list, used only until an org configures its service area
// (Team tab). Matches the first client's OFFICIAL coverage per
// mid-westerncommercialroofers.com/service-areas (checked 2026-07).
export const STATES = ["Alabama", "Arkansas", "Georgia", "Kentucky", "Louisiana", "Mississippi", "Missouri", "North Carolina", "Tennessee"];

// Full picker for the service-area manager.
export const US_STATES = [
  ["Alabama","AL"],["Alaska","AK"],["Arizona","AZ"],["Arkansas","AR"],["California","CA"],
  ["Colorado","CO"],["Connecticut","CT"],["Delaware","DE"],["District of Columbia","DC"],
  ["Florida","FL"],["Georgia","GA"],["Hawaii","HI"],["Idaho","ID"],["Illinois","IL"],
  ["Indiana","IN"],["Iowa","IA"],["Kansas","KS"],["Kentucky","KY"],["Louisiana","LA"],
  ["Maine","ME"],["Maryland","MD"],["Massachusetts","MA"],["Michigan","MI"],["Minnesota","MN"],
  ["Mississippi","MS"],["Missouri","MO"],["Montana","MT"],["Nebraska","NE"],["Nevada","NV"],
  ["New Hampshire","NH"],["New Jersey","NJ"],["New Mexico","NM"],["New York","NY"],
  ["North Carolina","NC"],["North Dakota","ND"],["Ohio","OH"],["Oklahoma","OK"],["Oregon","OR"],
  ["Pennsylvania","PA"],["Rhode Island","RI"],["South Carolina","SC"],["South Dakota","SD"],
  ["Tennessee","TN"],["Texas","TX"],["Utah","UT"],["Vermont","VT"],["Virginia","VA"],
  ["Washington","WA"],["West Virginia","WV"],["Wisconsin","WI"],["Wyoming","WY"],
];
export const AREA_KINDS = ["state", "county", "municipality", "zip"];
// The brands MCR actually installs, per their site: Duro-Last (Golden Eagle
// award contractor), Elevate (formerly Firestone), GAF, Carlisle.
export const VENDORS = ["Duro-Last", "Elevate (Firestone)", "GAF", "Carlisle", "Other"];
export const MATERIALS = ["TPO", "EPDM", "PVC", "Modified Bitumen", "Built-Up (BUR)", "Metal", "Spray Foam (SPF)"];
export const STATUSES = ["Bidding", "Awarded - Us", "Awarded - Competitor", "Lost - No Award", "Withdrawn"];
export const PROJECT_TYPES = ["Re-roof", "New Construction", "Repair"];
export const LOSS_REASONS = ["Price", "Relationship", "Schedule", "Scope", "Bonding", "Other"];
export const SIZE_BUCKETS = [
  ["10–50k sf", 10000, 50000],
  ["50–150k sf", 50000, 150000],
  ["150k+ sf", 150000, Infinity],
];
export const STATUS_COLORS = {
  "Bidding": "#B98A2E",
  "Awarded - Us": "#1F6FB2",
  "Awarded - Competitor": "#B4503C",
  "Lost - No Award": "#7A8290",
  "Withdrawn": "#9AA1AC",
};
export const PIE_PALETTE = ["#16314F", "#1F6FB2", "#5B9BD5", "#8FB8DD", "#B4503C", "#C8A04B", "#7A8290"];
export const NAVY = "#16314F", BLUE = "#1F6FB2", RED = "#B4503C", MUTED = "#7A8290";
