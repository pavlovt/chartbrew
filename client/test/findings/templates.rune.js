import { keyed } from "@re-runes/react/reactivity";
import { resource, visitor } from "../../src/api.rune";

// What `getChartTemplate` would be with `keyed`: one resource for each template.
export const templateOf = keyed((slug) => resource(() => ({ url: `/templates/${slug}` }), { groups: [visitor] }));
