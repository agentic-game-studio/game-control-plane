import {Flags} from '@oclif/core'
import {render} from 'ink'

import {BaseGameCommand} from '@cli/baseCommands/index.js'
import {AppleProfilesTable, Command, ProjectCredentialsTable} from '@cli/components/index.js'
import {CredentialsType, Platform} from '@cli/types'

export default class GameIosProfileStatus extends BaseGameCommand<typeof GameIosProfileStatus> {
  static override args = {}

  static override description = 'Shows the Game iOS Mobile Provisioning Profile Status.'

  static override examples = ['<%= config.bin %> <%= command.id %>']

  static override flags = {
    gameId: Flags.string({char: 'g', description: 'The ID of the game'}),
    noAppleAuth: Flags.boolean({char: 'f'}),
  }

  public async run(): Promise<void> {
    const {flags} = this
    const showApple = !flags.noAppleAuth

    const game = await this.getGame()

    const ctx = showApple ? (await this.refreshAppleAuthState()).context : null

    render(
      <Command command={this}>
        <ProjectCredentialsTable
          credentialTypeName="Mobile Provisioning Profile"
          queryProps={{platform: Platform.IOS, projectId: game.id, type: CredentialsType.CERTIFICATE}}
        />

        {ctx && <AppleProfilesTable ctx={ctx} project={game} />}
      </Command>,
    )
  }
}
