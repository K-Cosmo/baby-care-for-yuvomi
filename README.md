# Baby Care for Yuvomi

An independent, self-hosted Yuvomi extension for recording actual infant care events and sharing a factual care history between caregivers.

**Status:** early development; no installable release. A functional care-recording MVP is under development; target and human acceptance are pending.

See [architecture](doc/ARCHITECTURE.md), [product contract](doc/PRODUCT_CONTRACT.md), [status](doc/STATUS.md) and [BUILD-0001](doc/work/BUILD-0001-integration-baseline.md).

## Development checks

With Node.js 24 LTS: `cd sidecar && npm test`. No dependencies need installation. Tests use synthetic data only. The owner reports that CI for commit `4594cef` passed against Yuvomi 2.102.0 and a hardened Docker sidecar. See [development deployment and acceptance](deploy/README.md) and [BUILD-0001 evidence](doc/work/BUILD-0001-integration-baseline.md).

## License

[MIT](LICENSE).
