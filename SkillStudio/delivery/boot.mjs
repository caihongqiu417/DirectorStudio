// 启动器退出或异常中止时，标准输入管道关闭。server 注册的退出钩子会一并清理模型进程。
process.stdin.once('end',()=>process.exit(0))
process.stdin.resume()
await import('./server/start.mjs')
