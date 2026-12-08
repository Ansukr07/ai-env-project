import fs from 'node:fs/promises';
import {PresentationFile,FileBlob} from '@oai/artifact-tool';
const p=await PresentationFile.importPptx(await FileBlob.load('C:/env-project/output/Environmental_Awareness_Presentation.pptx'));
for(let i=0;i<p.slides.items.length;i++){const b=await p.export({slide:p.slides.items[i],format:'png',scale:1});await fs.writeFile('C:/env-project/.ppt-build/final-'+(i+1)+'.png',new Uint8Array(await b.arrayBuffer()));}
console.log('Rendered '+p.slides.items.length+' final slides');
