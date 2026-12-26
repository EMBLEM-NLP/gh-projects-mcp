// Dependency-free exact document contract, shared by the isolated Node 24
// mobile fixture and the Node 20 root pinned-schema regression.
export const nativeDescriptionDocuments=Object.freeze({read:'query ExactDescriptionRead($project:ID!){viewer{id login} node(id:$project){... on ProjectV2{id number title public closed shortDescription readme updatedAt owner{... on Organization{id login}}}}}',write:'mutation ExactDescription($project:ID!,$description:String!){updateProjectV2(input:{projectId:$project,shortDescription:$description}){projectV2{id shortDescription}}}'});
