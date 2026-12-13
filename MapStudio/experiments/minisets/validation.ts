// Browser build only. CSP disallows a runtime compiler, so parse with Zod's interpreter.
import {config} from 'zod/v4/core'
config({jitless:true})
