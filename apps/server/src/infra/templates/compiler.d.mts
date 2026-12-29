export const maxOutputBytes: number;
export function compileTemplate(source: string): string;
export function dependencies(source:string):readonly (readonly (string|number)[])[];
