export function paperWorld(){
  return {specVersion:'1.1',data:{
    id:'paper',name:'Paper',tags:['old_tag'],publication:{authors:[{name:'A'}],creatorNotes:'author_notes',updateUrl:'https://example.org/versions',
      release:{version:'1.0.0',publishedAt:'2026-01-01T00:00:00Z',notes:''}},
    characters:[{id:'user_id',name:'Player',userSelectable:true,prompt:'hello',
      load:{mode:'onMention',keywordLogic:'all',keywords:['yes'],excludeKeywords:['no']}}],
    openings:[{id:'at_home',name:'Start',userCharacterIds:['user_id'],content:'Hello'}],
    lorebook:{entries:[{id:'lore_id',prompt:'read me',load:{mode:'onDemand',description:'hint'}}]},
    extensions:{coverMosaicEnabled:false,custom:{cover_mosaic_enabled:'keep'}},
    ui:{messageRules:[]},
    state:{global:[{id:'hp_max',type:'json',value:{user_selectable:42},description:'Health'}]},
  }};
}
export const paperPreset={specVersion:'1.1',id:'paper',name:'Paper',instructions:[],useWorld:true,plugins:[],context:{maxContextTokens:1024,maxOutputTokens:256}};
