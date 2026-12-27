const paths={
  spark:'M10 3C9 10 8 11 2 12c6 1 7 2 8 9 1-7 2-8 8-9-6-1-7-2-8-9ZM19 2v6m-3-3h6',
  wrench:'M21 7a6 6 0 0 1-8 7L6 21a2.12 2.12 0 0 1-3-3l7-7a6 6 0 0 1 7-8l-4 4 4 4z',
  running:'M21 12a9 9 0 1 1-9-9',
  success:'m5 12 4 4L19 6',
  failed:'m6 6 12 12M6 18 18 6',
  interrupted:'M8 5v14m8-14v14',
  open:'M6 18 18 6M7 6h11v11',
};
export function ActivityIcon({kind}:{kind:keyof typeof paths}){
  return <svg data-activity-icon={kind} aria-hidden="true" width="16" height="16" viewBox="0 0 24 24"
    fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
    <path d={paths[kind]}/>
  </svg>;
}
