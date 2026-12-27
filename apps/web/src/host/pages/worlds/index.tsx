export {WorldLibraryPage} from './WorldLibraryPage.js';
export const loadWorldDetailPage=async()=>({Component:(await import('./WorldDetailPage.js')).WorldDetailPage});
