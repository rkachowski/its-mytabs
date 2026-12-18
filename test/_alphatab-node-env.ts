// alphaTab treats any global scope that is an instance of `Window` as a
// browser, and Deno still defines `Window` (without a `window` global), so
// alphaTab's browser start-up code crashes. Hiding `Window` makes alphaTab take
// its Node path. Import this before "@coderline/alphatab".
delete (globalThis as Record<string, unknown>).Window;
