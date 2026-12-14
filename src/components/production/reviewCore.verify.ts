import assert from 'node:assert/strict';
import {covered,validateAgentReview,canApproveReview} from './reviewCore';
assert.deepEqual(covered([{startFrame:0,durationInFrames:10},{startFrame:15,durationInFrames:5}],30),[{startFrame:10,endFrame:15},{startFrame:20,endFrame:30}]);
assert.deepEqual(covered([{startFrame:0,durationInFrames:25},{startFrame:10,durationInFrames:20}],30),[]);
const agent=validateAgentReview({findings:[],sampledFrames:[5,1,5],notes:'Amostras revisadas',audioChecked:false},30);assert.deepEqual(agent.sampledFrames,[1,5]);assert.throws(()=>validateAgentReview({...agent,sampledFrames:[30]},30));assert.equal(canApproveReview({projectId:'p',revision:'r',round:1,technical:[],agent,createdAt:0}),true);
