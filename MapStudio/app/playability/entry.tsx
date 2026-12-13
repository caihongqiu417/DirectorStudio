import {createRoot} from 'react-dom/client'
import {PlayWorkbench} from './Workbench.js'

const mount=document.querySelector<HTMLElement>('#play')!
const showExample=new URLSearchParams(location.search).get('example')==='preview'
createRoot(mount).render(<PlayWorkbench exampleUrl={mount.dataset.example} initialExample={showExample}/>)
