import {PreviewStream,type PreviewProvider,type PreviewFrame} from '../../sdk/preview.js'
import {createHistory,type Sample,type Options} from './history.js'

type Output=ReturnType<ReturnType<typeof createHistory>['push']>

/** 一个预览窗口一条流。只有 PreviewStream 接纳的响应才能进入历史。
 * 关闭窗口、换工程或切回原图时调用 clear，连同尚未返回的请求一起作废。 */
export function createPreview<T>(options:Options,provide:PreviewProvider<T,Uint8Array>){
  const stream=new PreviewStream(provide)
  const history=createHistory(options)
  return {
    submit(frame:PreviewFrame<T>,sample:Sample,display:(result:Output)=>void){
      const ticket={...sample,changed:sample.changed?.slice()}
      return stream.submit(frame,rgba=>display(history.push(frame,rgba,ticket)))
    },
    clear(){
      stream.clear()
      history.clear()
    }
  }
}
