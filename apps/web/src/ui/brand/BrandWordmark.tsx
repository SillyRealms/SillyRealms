declare const __SR_WORDMARKS__:Record<'cut'|'soft',string>;

function wordmark(svg: string) {
  const viewBox = /viewBox="([^"]+)"/.exec(svg)?.[1];
  const __html = svg.slice(svg.indexOf('>') + 1, svg.lastIndexOf('</svg>'));
  return { viewBox, dangerouslySetInnerHTML: { __html } };
}

export function BrandWordmark({variant = 'cut'}: {variant?: 'cut' | 'soft'}) {
  return <>
    <img src="/assets/favicon.svg" width={26} height={26} alt="" draggable={false}/>
    <svg role="img" aria-label="SillyRealms" fill="currentColor" {...wordmark(__SR_WORDMARKS__[variant])}/>
  </>;
}
