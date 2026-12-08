import fs from 'node:fs/promises';
import { Presentation, PresentationFile } from '@oai/artifact-tool';
import { resolvePresentationFont, applyPresentationChartFont, finalizePresentation } from 'file:///C:/Users/91878/.codex/plugins/cache/openai-primary-runtime/presentations/26.909.12148/skills/presentations/container_tools/artifact_tool_utils.mjs';
const root='C:/env-project', skill='C:/Users/91878/.codex/plugins/cache/openai-primary-runtime/presentations/26.909.12148/skills/presentations';
const font=resolvePresentationFont();
const p=Presentation.create({slideSize:{width:1280,height:720}});
const ink='#173E32', muted='#53675B', green='#24865C', cream='#F5F4EB', gold='#B07935';
function text(s,t,x,y,w,h,size=28,color=ink,bold=false){let o=s.shapes.add({geometry:'textbox',position:{left:x,top:y,width:w,height:h},fill:'none',line:{fill:'none',width:0}});o.text=t;o.text.style={typeface:font,fontSize:size,color,bold,autoFit:'none'};return o;}
function slide(title,note=''){let s=p.slides.add();s.background.fill=cream;text(s,title,64,44,1152,100,44,ink,true);text(s,String(p.slides.items.length).padStart(2,'0'),1160,657,50,30,18,muted);s.speakerNotes.textFrame.setText(note+'\nProject source: campus-environmental-awareness-prd.md, Draft 1.0, 2 October 2026. Targets are proposed pilot acceptance criteria, not measured results.');return s;}
function row(s,n,title,body,y){text(s,n,64,y,90,90,54,green,true);text(s,title,172,y+3,980,45,29,ink,true);text(s,body,172,y+51,990,66,25,muted);}
let s=slide('Generative AI-Based Adaptive\nEnvironmental Awareness Assessment\nfor College Campuses');
text(s,'Project proposal',68,430,1040,45,28,green,true);text(s,'Personalized assessment grounded in approved campus guidance',68,490,1040,100,32,muted);
s=slide('Introduction');
text(s,'A short assessment that identifies what each student needs to learn',64,159,1100,90,36,ink,true);
text(s,'15',64,288,200,120,96,green,true);text(s,'baseline questions',64,411,320,50,27,ink,true);text(s,'3 items in each of 5 topics',64,470,330,90,26,muted);
let coverage=s.charts.add('bar',{position:{left:440,top:264,width:735,height:285},categories:['Waste','Water','Energy','E-waste','Plastics'],series:[{name:'Baseline items',values:[3,3,3,3,3],fill:green}],barOptions:{direction:'column',grouping:'clustered'},hasLegend:false,dataLabels:{showValue:true,position:'outEnd'}});applyPresentationChartFont(coverage,{fontFamily:font});
text(s,'Student output: category profile, explanations and campus learning resources',64,576,1110,65,26,muted);
s=slide('Problem Identification');
text(s,'Problem statement',64,165,1050,45,27,green,true);
text(s,'College campuses lack a reliable way to identify each student’s environmental awareness gaps and provide learning matched to local campus practices.',64,226,1135,190,38,ink,true);
text(s,'Static questions',64,470,350,50,29,green,true);text(s,'Same sequence for everyone',64,528,350,85,25,muted);
text(s,'One total score',455,470,350,50,29,green,true);text(s,'Category gaps stay hidden',455,528,350,85,25,muted);
text(s,'Generic guidance',846,470,350,50,29,green,true);text(s,'Local rules may differ',846,528,350,85,25,muted);
s=slide('Background / Need for the Project','Illustrative category scores show why an overall score can hide gaps. These figures do not describe an actual campus or participant.');
text(s,'The same overall score can hide very different learning needs',64,148,1120,70,32,ink,true);
let c=s.charts.add('bar',{position:{left:60,top:249,width:760,height:350},categories:['Waste','Water','Energy','E-waste','Plastics'],series:[{name:'Illustrative score (%)',values:[40,80,70,30,80],fill:green}],barOptions:{direction:'column',grouping:'clustered'},hasLegend:false,dataLabels:{showValue:true,position:'outEnd'}});applyPresentationChartFont(c,{fontFamily:font});
text(s,'60%',880,258,270,95,76,green,true);text(s,'overall score',880,363,270,50,28,ink,true);text(s,'Targeted support should prioritize waste and e-waste concepts.',880,433,290,150,27,muted);
text(s,'Illustrative example only. Category scores are percentages.',64,631,1090,40,20,muted);
s=slide('Existing System');
row(s,'01','Awareness campaigns','Posters, workshops and orientation sessions communicate general guidance.',174);
row(s,'02','Fixed quizzes','Students answer the same items and usually receive a total score.',324);
row(s,'03','Manual follow-up','Staff review feedback and choose the next campaign topic.',474);
s.speakerNotes.textFrame.setText('Conceptual baseline from the project brief. Validate actual campus practices during discovery. This is not a survey of every existing platform.');
s=slide('Objectives / Proposed Idea');
text(s,'Approved sources',64,167,310,46,29,green,true);text(s,'Campus staff verify policy and learning material.',64,224,310,115,26,muted);
text(s,'Adaptive assessment',455,167,360,46,29,green,true);text(s,'Reviewed AI questions match topic, difficulty and learner uncertainty.',455,224,360,125,26,muted);
text(s,'Personalized feedback',866,167,350,46,29,green,true);text(s,'Students receive explanations and resources. Staff see aggregate gaps.',866,224,350,130,26,muted);
for(const x of [358,770]) s.shapes.add({geometry:'rightArrow',position:{left:x,top:362,width:75,height:29},fill:green,line:{fill:'none',width:0}});
text(s,'95%',64,426,250,100,74,green,true);text(s,'factual correctness',64,528,330,50,25,ink);
text(s,'≥10 pp',455,426,350,100,74,green,true);text(s,'mean pre/post gain',455,528,350,50,25,ink);
text(s,'0.80',866,426,300,100,74,green,true);text(s,'weak-area macro F1',866,528,350,50,25,ink);
text(s,'Proposed pilot targets. Every generated question requires approval before use.',64,631,1130,40,20,muted);
s=slide('Project Plan / Next Steps','Proposed 12-week schedule is an authoring assumption. The PRD defines phases but does not prescribe week counts.');
const phases=[['01','Weeks 1–2','Discovery','Sources, taxonomy and privacy review'],['02','Weeks 3–4','Content foundation','Reviewed bank and validation workflow'],['03','Weeks 5–8','Student MVP','Adaptive session and feedback'],['04','Weeks 9–10','Coordinator pilot','Aggregate dashboard and audit trail'],['05','Weeks 11–12','Evaluation','Pre/post comparison and go/no-go']];
phases.forEach((a,i)=>{let x=64+i*233;text(s,a[0],x,171,210,80,60,green,true);text(s,a[1],x,268,215,45,25,gold,true);text(s,a[2],x,327,215,82,27,ink,true);text(s,a[3],x,430,205,140,25,muted);});
text(s,'Proposed timeline. Next action: confirm campus source owners and baseline assessment.',64,618,1130,50,22,muted);
s=slide('Applications of the Project');
row(s,'01','Student orientation','Identify starting knowledge and recommend campus-specific learning.',165);
row(s,'02','Sustainability campaigns','Use aggregate topic gaps to choose messages and compare pre/post awareness.',315);
row(s,'03','Coursework and research','Support formative learning and consented evaluation of adaptive assessment.',465);
text(s,'Awareness scores measure knowledge. Operational savings require separate measurement.',64,633,1110,35,20,muted);
s=slide('SDG Goals Mapped to the Project','Sources: https://sdgs.un.org/2030agenda and https://sdgs.un.org/goals. Mapping is a project interpretation, not UN certification.');
row(s,'4','Quality Education · Target 4.7','Assess knowledge and skills for sustainable development through personalized learning.',164);
row(s,'12','Responsible Consumption and Production · Target 12.8','Improve awareness of waste segregation, e-waste and single-use plastics.',315);
row(s,'13','Climate Action · Target 13.3','Support environmental education through energy conservation and climate awareness.',466);
text(s,'Primary mapping: educational awareness. Resource outcomes need independent evidence.',64,633,1110,35,20,muted);
await (await PresentationFile.exportPptx(p)).save(root+'/.ppt-build/candidate.pptx');
for(let i=0;i<p.slides.items.length;i++){const b=await p.export({slide:p.slides.items[i],format:'png',scale:1});await fs.writeFile(root+'/.ppt-build/slide-'+(i+1)+'.png',new Uint8Array(await b.arrayBuffer()));}
const result=await finalizePresentation({workspaceDir:root,candidatePath:root+'/.ppt-build/candidate.pptx',finalPath:root+'/output/Environmental_Awareness_Presentation.pptx',pythonExecutable:'C:/Users/91878/.cache/codex-runtimes/codex-primary-runtime/dependencies/python/python.exe',integrityValidatorPath:skill+'/container_tools/inspect_presentation_package_integrity.py',layoutValidatorPath:skill+'/container_tools/inspect_presentation_layout_geometry.py',layoutArgs:['--expected-slide-size-emu','12192000,6858000','--validate-heading-fit'],explicitTotalSlideCount:9,requiredNativeChartOwnerSlides:[2,4],materializeLiteralChartWorkbooks:true,fontPolicy:{basis:'design',families:[font]},verifyArtifactToolImport:true,receiptPath:root+'/.ppt-build/validation-final.json'});
console.log(JSON.stringify(result));



