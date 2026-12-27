// Vercel Ignored Build Step: exit 0 = skip build, exit 1 = build.
// Prevent duplicate deployments: test branch only builds the Preview project,
// other branches only build the shop project.
const ref = process.env.VERCEL_GIT_COMMIT_REF || "";
const projectId = process.env.VERCEL_PROJECT_ID || "";
const previewProjectId = "prj_J8fEorEkdw1yzjxaoaZM146vxMH5";
const shopProjectId = "prj_n4yikTR9kpS1jgcEnsI8H5LQARQM";
const isTestBranch = ref === "test/shop-checkout-isolated";
if (projectId === previewProjectId && !isTestBranch) process.exit(0);
if (projectId === shopProjectId && isTestBranch) process.exit(0);
process.exit(1);
