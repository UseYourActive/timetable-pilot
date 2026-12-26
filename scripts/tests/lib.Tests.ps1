# Run: pwsh -c "Invoke-Pester scripts/tests"
BeforeAll { . "$PSScriptRoot/../_lib.ps1" }

Describe 'Test-NodeSupported' {
  It 'accepts <v>' -ForEach @(
    @{ v = 'v22.22.2' }, @{ v = 'v22.30.0' }, @{ v = 'v24.15.0' }, @{ v = 'v24.24.0' },
    @{ v = 'v26.0.0' }, @{ v = 'v27.1.0' }
  ) { Test-NodeSupported $v | Should -BeTrue }

  It 'rejects <v>' -ForEach @(
    @{ v = 'v20.19.0' }, @{ v = 'v22.12.0' }, @{ v = 'v22.22.1' }, @{ v = 'v23.11.0' },
    @{ v = 'v24.14.9' }, @{ v = 'v25.9.0' }, @{ v = '' }, @{ v = 'not-a-version' }
  ) { Test-NodeSupported $v | Should -BeFalse }
}
