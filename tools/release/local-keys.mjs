import assert from 'node:assert/strict';
import {execFileSync,spawnSync} from 'node:child_process';
import {createPrivateKey,createPublicKey,generateKeyPairSync,randomBytes} from 'node:crypto';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {homedir} from 'node:os';
import {join} from 'node:path';

const root=join(homedir(),'.sillyrealms-signing');
const ota=join(root,'ota');
export const store=join(root,'android','release.keystore');
const service=kind=>'com.sillyrealms.release.'+kind;
const account='SillyRealms';
const security='/usr/bin/security';

function password(kind){
  const response=spawnSync(security,['find-generic-password','-a',account,'-s',service(kind),'-w'],{encoding:'utf8'});
  const value=response.stdout?.trim();
  if(response.status!==0||!/^[0-9a-f]{64}$/.test(value))throw Error('Cannot unlock local signing key for '+kind);
  return value;
}

function createPassword(kind){
  const value=randomBytes(32).toString('hex');
  // Interactive mode keeps the randomly generated password out of argv and terminal output.
  const input='add-generic-password -a '+account+' -s '+service(kind)+' -w '+value+'\n';
  const child=spawnSync(security,['-i'],{input,stdio:['pipe','ignore','ignore']});
  if(child.status!==0||password(kind)!==value)throw Error('Could not create a new Keychain item for '+kind);
  return value;
}

function encode(key){
  assert.equal(key.asymmetricKeyDetails?.namedCurve,'prime256v1');
  return key.export({type:'spki',format:'der'}).toString('base64');
}
export async function publicKey(){
  return encode(createPublicKey(await readFile(join(ota,'public.pem'))));
}
export async function signingKey(){
  const key=createPrivateKey({key:await readFile(join(ota,'private.pem')),passphrase:password('ota')});
  assert.equal(encode(createPublicKey(key)),await publicKey(),'OTA keys do not match');
  return key;
}
export function signApk(tools,source,output){
  const signer=join(tools,'apksigner');
  const input=password('android')+'\n';
  execFileSync(signer,['sign','--ks',store,'--ks-key-alias','sr-release','--ks-pass','stdin','--v4-signing-enabled','false',
    '--out',output,source],{input,stdio:['pipe','inherit','inherit']});
  execFileSync(signer,['verify','--print-certs',output],{stdio:'inherit'});
  execFileSync(join(tools,'zipalign'),['-c','-P','16','4',output],{stdio:'inherit'});
}

async function initialize(){
  assert.equal(process.platform,'darwin','Key creation uses macOS Keychain');
  process.umask(0o077);
  // Refuse to overwrite or rotate any existing signing identity.
  await mkdir(root,{mode:0o700});
  await mkdir(ota);
  await mkdir(join(root,'android'));
  const keys=generateKeyPairSync('ec',{namedCurve:'prime256v1'});
  const passphrase=createPassword('ota');
  const write=(name,content)=>writeFile(join(ota,name),content,{flag:'wx',mode:0o600});
  await write('private.pem',keys.privateKey.export({type:'pkcs8',format:'pem',cipher:'aes-256-cbc',passphrase}));
  await write('public.pem',keys.publicKey.export({type:'spki',format:'pem'}));
  await signingKey();
  const pass=createPassword('android');
  execFileSync('/usr/bin/keytool',['-genkeypair','-alias','sr-release','-keystore',store,'-storetype','PKCS12',
    '-keyalg','RSA','-keysize','3072','-validity','12000','-dname','CN=SillyRealms Android Release'],
    {input:pass+'\n'+pass+'\n',stdio:['pipe','ignore','pipe']});
  console.log('Created local OTA and Android signing identities under '+root);
}

if(import.meta.main){
  switch(process.argv[2]){
    case 'init':await initialize();break;
    case 'public':console.log(await publicKey());break;
    case 'check':await signingKey();password('android');console.log('Signing credentials accessible');break;
    default:throw Error('Expected init, public or check');
  }
}
