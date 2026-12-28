import {mkdir,symlink,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {expect,it,onTestFinished} from 'vitest';
import {assetDirectory} from './asset-directory.js';
import {createScratch} from './scratch.js';

it('limits traversal to regular files and rejects links, traversal and cancellation',async()=>{
  const temp=await createScratch();
  onTestFinished(temp.dispose);
  const root=temp.root,assets=join(root,'assets'),dir=assetDirectory(root),signal=new AbortController().signal;
  expect(await dir.list(signal)).toEqual([]);
  await mkdir(assets);
  await writeFile(join(root,'secret'),'private');
  await writeFile(join(assets,'data'),'123');
  expect(await dir.list(signal)).toMatchObject([{path:'assets/data',stat:{size:3}}]);
  await expect(dir.list(AbortSignal.abort())).rejects.toThrow();
  await symlink(root,join(assets,'link'),'dir');
  await expect(dir.list(signal)).rejects.toThrow('INVALID_ASSET_PATH');
  await expect(dir.locate('assets/link/secret')).rejects.toThrow('INVALID_ASSET_PATH');
  await expect(dir.locate('assets/../secret')).rejects.toThrow('INVALID_ASSET_PATH');
});
