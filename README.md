# Baby Care for Yuvomi

An independent, self-hosted Yuvomi extension for recording actual infant care events and sharing a factual care history between caregivers.

**Status:** early development; no installable release. The integration probe does not record care data.

See [architecture](doc/ARCHITECTURE.md), [product contract](doc/PRODUCT_CONTRACT.md), [status](doc/STATUS.md) and [BUILD-0001](doc/work/BUILD-0001-integration-baseline.md).

## Development checks

With Node.js 24 LTS: `cd sidecar && npm test`. No dependencies need installation. Tests use synthetic data only. CI also exercises actual Yuvomi 2.96.0 sessions and permissions and a hardened Docker sidecar. Manual browser and rootless target checks remain open. See [development deployment and acceptance](deploy/README.md).

## License

[MIT](LICENSE).
