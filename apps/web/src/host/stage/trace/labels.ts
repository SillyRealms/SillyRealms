import {useText} from '../../../ui/index.js';
import {i18n} from '../../../ui/i18n/instance.js';
import type {Mode,ModelPhase,NodeStatus,PayloadPart,Phase,Source} from '@sillyrealms/contracts/observation';
import type {NodeInfo} from '@sillyrealms/contracts/trace';

export function useLabels(){
  const t=useText();
  const mode:Record<Mode,string>={
    run:t('正式执行','Run','正式実行'),execute:t('临时执行','Execute','一時実行'),complete:t('直接推理','Complete','直接推論')
  };
  const phase:Record<ModelPhase,string>={
    initial:t('首次请求','Initial request','初回リクエスト'),continuation:t('续接请求','Continuation','継続リクエスト'),
    compaction:t('上下文压缩','Context compaction','コンテキスト圧縮')
  };
  const status:Record<NodeStatus,string>={
    partialFailure:t('部分失败','Partial failure','一部失敗'),
    running:t('执行中','Running','実行中'),completed:t('完成','Completed','完了'),failed:t('失败','Failed','失敗'),
    cancelled:t('取消','Cancelled','キャンセル'),stopped:t('停止','Stopped','停止')
  };
  const stage:Record<Phase,string>={
    initialize:t('执行初始化','Initialize','初期化'),context:t('上下文组装','Build context','コンテキスト構築'),
    accept:t('用户消息提交','Commit user message','入力を保存'),tools:t('工具准备','Prepare tools','ツールの準備'),
    budget:t('上下文预算计算','Context budget','コンテキスト予算'),compact:t('上下文压缩','Compact context','コンテキスト圧縮'),
    model:t('模型请求','Model request','モデルリクエスト'),assistant:t('助手消息提交','Commit reply','応答を保存'),
    tool:t('工具调用','Tool call','ツール実行'),toolResult:t('工具结果提交','Commit tool result','ツール結果を保存'),
    settle:t('执行结算','Finalize','実行結果'),hook:'Hook',implementation:t('实现者','Handler','実装者')
  };
  const parts:Record<string,string>={
    input:t('输入','Input','入力'),result:t('执行结果','Result','実行結果'),error:t('异常','Error','エラー'),
    assembled:t('最终上下文','Final context','最終コンテキスト'),
    parameters:t('参数','Parameters','パラメータ'),history:t('历史范围','History','履歴'),
    selection:t('执行配置','Configuration','実行設定'),instructions:t('指令渲染','Instructions','指示'),
    variables:t('变量','Variables','変数'),request:t('原始请求','Raw request','元のリクエスト'),
    response:t('原始响应','Raw response','元の応答'),output:t('输出','Output','出力'),
    reads:t('变量读取','Variable reads','変数の読み取り'),missing:t('缺失变量','Missing variables','未定義の変数'),
    sources:t('数据来源','Data sources','データソース'),catalog:t('预设来源与版本','Preset source and revision','プリセットの提供元とバージョン'),
    dependency:t('插件依赖异常','Plugin dependency error','プラグインの依存関係エラー'),
    dependencies:t('变量依赖','Variable dependencies','変数の依存関係'),skills:t('技能列表','Skills','スキル一覧'),
    processing:t('处理记录','Processing log','処理記録'),events:t('通知结果','Notifications','通知結果')
  } satisfies Record<PayloadPart|'assembled'|'output',string>;
  function reason(code:string){
    if(code==='length')return t('达到输出长度上限','Output limit reached','出力上限に到達');
    if(code==='cancelled'||code==='CANCELLED')return t('已取消','Cancelled','キャンセル済み');
    const descriptions:Record<string,string>={
      EXECUTION_FAILED:t('执行失败','Execution failed','実行に失敗しました'),
      SETTLEMENT_FAILED:t('执行结算失败','Finalization failed','実行結果の確定に失敗しました'),
      MODEL_REQUIRED:t('未选择模型','No model selected','モデルが未選択です'),
      MODEL_FAILED:t('模型请求失败','Model request failed','モデルへのリクエストに失敗しました'),
      PROVIDER_QUOTA:t('达到模型配额或频率限制','Model quota or rate limit reached','モデルの利用上限またはレート制限に到達'),
      PROVIDER_REJECTED:t('模型供应商拒绝了请求','Provider rejected the request','プロバイダーがリクエストを拒否しました'),
      CONTEXT_WINDOW_EXCEEDED:t('超出上下文窗口','Context window exceeded','コンテキストの上限を超えました'),
      SUMMARY_NO_PROGRESS:t('压缩后上下文未缩短','Compaction did not reduce context size','圧縮後もコンテキストが短くなりませんでした'),
      TEMPLATE_VARIABLE_MISSING:t('缺少模板变量','Missing template variable','テンプレート変数が未定義です'),
      PLUGIN_MISSING:t('缺少依赖插件','Required plugin missing','必要なプラグインがありません'),
      PLUGIN_DISABLED:t('依赖插件未启用','Required plugin disabled','必要なプラグインが無効です'),
      PLUGIN_UNAVAILABLE:t('依赖插件不可用','Required plugin unavailable','必要なプラグインを利用できません'),
      TOOL_INCOMPLETE:t('工具结果不完整','Incomplete tool results','ツールの結果が不完全です'),
      TOOL_DISPATCH_REJECTED:t('工具调用被拒绝','Tool call rejected','ツール呼び出しが拒否されました')
    };
    const message=descriptions[code]??i18n.t('errors:codes.'+code,{defaultValue:''});
    return message?message+' · '+code:code;
  }
  function title(node:NodeInfo){
    const {kind,meta}=node;
    if(kind==='implementation')return meta.participant?.name??stage[kind];
    if(kind==='model')return stage.model+' #'+meta.index;
    return meta.name??stage[kind];
  }
  const source=(s:Source)=>s.providerType===null?t('平台输入','Platform','プラットフォーム'):
    s.providerType==='world'?t('世界组件','World component','ワールドコンポーネント'):s.name;
  return {t,title,status,parts,source,mode,phase,reason};
}
export function duration(start:number,end:number|null){
  const ms=(end??Date.now())-start;
  return ms<1000?ms+'ms':(ms/1000).toFixed(2)+'s';
}
