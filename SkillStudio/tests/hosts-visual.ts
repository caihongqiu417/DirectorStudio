import {readFile} from 'node:fs/promises'
import {join} from 'node:path'
import {exportGeometry} from '../adapters/geometry/export.js'
import {projectSchema} from '../sdk/document.js'
import {createForm} from '../vfx/generator.js'

const [file,dir]=process.argv.slice(2)
const doc=projectSchema.parse(JSON.parse(await readFile(file,'utf8')))
await exportGeometry(doc,join(dir,'original'))
Object.assign(doc.skills[0],{shape:'custom',form:createForm({symmetry:'spiral',blade:'petal',count:5,layers:2,
  width:.38,curve:.54,sweep:.42,spin:2.6,flutter:.55,core:'facet'}),name:'螺旋花瓣'})
await exportGeometry(doc,join(dir,'custom'))
