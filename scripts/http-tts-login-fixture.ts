import type {HttpTtsRule} from '../src/http-tts-rules';

export function publicHttpTtsRule(baseUrl:string):HttpTtsRule{
  return {id:122,name:'Public login voice',lastUpdateTime:1,
    url:baseUrl+'/protected?text={{speakText}}&speed={{speakSpeed}}&voice={{currentToneID}}&speaker={{currentSpeakerName}}&emotion={{currentEmotionTag}}&emotionName={{currentEmotionName}}',
    loginUi:JSON.stringify([{name:'user',viewName:'用户名'},{name:'password',viewName:'密码',type:'password'}]),
    loginUrl:'function login(){var reply=java.post("/login",JSON.stringify({user:result.user,password:result.password}));if(reply.code()!==200)throw Error("公开服务登录失败");source.putLoginHeader({Authorization:"Bearer "+JSON.parse(reply.body()).token});}',
    speakersJson:JSON.stringify([{groupName:'公开语音',items:[{speakerName:'公开女声',toneID:'public-female'}]},{name:'公开男声',tone_id:'public-male'}]),
    emotionsJson:JSON.stringify([{emotionName:'平静',emotionTag:'calm'},{groupName:'公开情绪',items:[{name:'开心',tag:'happy'}]}]),
    contentType:'audio/wav'};
}
