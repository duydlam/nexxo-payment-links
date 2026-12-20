<!-- nexxo-fp: 03f978fe -->

# Release path filter

Codex / GPT-6. Skip production releases for documentation, agent logs and evidence only. Publish the outstanding production log to main.

Changed .github/workflows/release.yml in 78f709c. The push filter ignores docs/**, agent-log/**, evidence/** and Markdown or MDX at any depth. Mixed pushes with other paths still qualify. CI is unchanged. The separate log push includes agent-log/20261220-172047-production-8289437.md and this task log.

Checked actionlint 1.7.12, Prettier, 15 local path scenarios against the parsed workflow, Git diff checks, fingerprints and staged filenames. The two separate pushes allow comparing GitHub Actions by commit SHA.
