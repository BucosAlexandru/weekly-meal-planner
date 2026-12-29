// The example week: 14 of the public recipes, for a FICTITIOUS client of a FICTITIOUS
// nutritionist. Pure; used by pro-week-publish.mjs, the tests and Cypress.
import { mealFromRecipe } from '../../public/js/pro-dash-core.js';

export const DEMO_WEEK = { d1l: 465, d1c: 19, d2l: 466, d2c: 577, d3l: 12, d3c: 571, d4l: 246, d4c: 457, d5l: 420, d5c: 491, d6l: 22, d6c: 194, d7l: 238, d7c: 587 };
export const demoMeals = (recipes, lang) => Object.fromEntries(Object.entries(DEMO_WEEK).map(([s, id]) => [s, mealFromRecipe(recipes.find(r => r.id === id), r => r.name[lang] || r.name.en)]));
