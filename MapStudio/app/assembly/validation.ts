import {z} from 'zod'
// 独立入口遵循本机页面的脚本策略。在创建任何 schema 前选择无动态代码的校验器
z.config({jitless:true})
