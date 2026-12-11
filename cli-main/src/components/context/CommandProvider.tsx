import type {Command as OclifCommand} from '@oclif/core'
import React, {useState} from 'react'

import {BaseCommand} from '@cli/baseCommands/index.js'

export type CommandContextType = {
  command: BaseCommand<typeof OclifCommand> | null
  setCommand: (command: BaseCommand<typeof OclifCommand>) => void
}

export const CommandContext = React.createContext<CommandContextType>({
  command: null,
  setCommand() {},
})

interface Props {
  children: React.ReactNode
  command?: BaseCommand<typeof OclifCommand>
}

export const CommandProvider = (props: Props) => {
  const [command, setCommand] = useState<BaseCommand<typeof OclifCommand> | null>(props.command || null)
  return <CommandContext.Provider value={{command, setCommand}}>{props.children}</CommandContext.Provider>
}
