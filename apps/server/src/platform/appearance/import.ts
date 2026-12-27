import type {MarkdownStyles} from './markdown.js';
import type {createThemeFiles} from './themes.js';

type Dependencies = {
  themes: Pick<ReturnType<typeof createThemeFiles>, 'prepareImport' | 'install'>;
  markdownStyles: Pick<MarkdownStyles, 'import'>;
};

export function createImportTheme({themes, markdownStyles}: Dependencies) {
  return async (filename: string, bytes: Uint8Array) => {
    const theme = await themes.prepareImport(filename, bytes);
    let readingStyle: ReturnType<MarkdownStyles['import']> | undefined;
    const result = themes.install(theme, replacing => {
      if (theme.reading) readingStyle = markdownStyles.import('theme-' + theme.id + '.css', theme.reading, replacing);
    });
    return {...result, ...(readingStyle && {readingStyle})};
  };
}
