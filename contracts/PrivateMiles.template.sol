// SPDX-License-Identifier: GPL-3.0
pragma solidity ^0.8.24;
import {ERC721} from "@openzeppelin/contracts/token/ERC721/ERC721.sol";
import {Base64} from "@openzeppelin/contracts/utils/Base64.sol";
import {Strings} from "@openzeppelin/contracts/utils/Strings.sol";
import {Groth16Verifier} from "./DistanceVerifier.sol";

/// @notice Shared collection of ZK distance verified, permanently soulbound milestones.
/// @dev A token records a public goal, not GPS, ciphertext, keys or source-file hashes.
/// A fixed Groth16 verifier checks the numeric distance claim, wallet and chain.
/// This does not authenticate Garmin files or a physical run.
contract PrivateMiles is ERC721, Groth16Verifier {
 using Strings for uint256;
 struct Milestone { uint32 thresholdMeters; bytes32 publicDigest; uint256 commitment; }
 uint256 public nextTokenId=1;
 mapping(uint256=>Milestone) public milestones;
 mapping(address=>mapping(bytes32=>bool)) public mintedBy;
 mapping(uint256=>bool) public usedCommitments;
 event MilestoneMinted(address indexed holder,uint256 indexed tokenId,uint32 thresholdMeters,bytes32 publicDigest,uint256 commitment);
 /// @dev ERC-5192: every minted token is locked permanently.
 event Locked(uint256 tokenId);
 error InvalidMilestone();
 error AlreadyMinted();
 error InvalidProof();
 error CommitmentAlreadyUsed();
 error Soulbound();
 constructor() ERC721("zkStrava Private Miles","ZKMI") {}
 function supportsInterface(bytes4 interfaceId) public view override returns(bool){
  return interfaceId==0xb45a3c0e||super.supportsInterface(interfaceId);
 }
 function locked(uint256 tokenId) external view returns(bool){
  _requireOwned(tokenId);
  return true;
 }
 function approve(address,uint256) public pure override {revert Soulbound();}
 function setApprovalForAll(address,bool) public pure override {revert Soulbound();}
 function transferFrom(address,address,uint256) public pure override {revert Soulbound();}
 // ERC721's three-argument overload calls this virtual four-argument overload.
 function safeTransferFrom(address,address,uint256,bytes memory) public pure override {revert Soulbound();}
 function _update(address to,uint256 tokenId,address auth) internal override returns(address){
  // Defense in depth: no internal transfer or burn path may move an existing token.
  if(_ownerOf(tokenId)!=address(0))revert Soulbound();
  return super._update(to,tokenId,auth);
 }
 function mint(uint32 thresholdMeters,bytes32 publicDigest,uint256[2] calldata a,uint256[2][2] calldata b,uint256[2] calldata c,uint256[4] calldata publicSignals) external returns(uint256 tokenId){
  if(thresholdMeters==0||thresholdMeters>1000000||publicDigest==bytes32(0))revert InvalidMilestone();
  if(mintedBy[msg.sender][publicDigest])revert AlreadyMinted();
  if(publicSignals[1]!=thresholdMeters||publicSignals[2]!=uint256(uint160(msg.sender))||publicSignals[3]!=block.chainid)revert InvalidProof();
  if(usedCommitments[publicSignals[0]])revert CommitmentAlreadyUsed();
  // The generated verifier uses EVM assembly return. An external STATICCALL keeps
  // that return inside verification, rather than returning early from mint.
  if(!this.verifyProof(a,b,c,publicSignals))revert InvalidProof();
  mintedBy[msg.sender][publicDigest]=true;
  usedCommitments[publicSignals[0]]=true;
  tokenId=nextTokenId++;
  milestones[tokenId]=Milestone(thresholdMeters,publicDigest,publicSignals[0]);
  _safeMint(msg.sender,tokenId);
  emit Locked(tokenId);
  emit MilestoneMinted(msg.sender,tokenId,thresholdMeters,publicDigest,publicSignals[0]);
 }
 function distanceLabel(uint32 meters) public pure returns(string memory){
  string memory whole=uint256(meters/1000).toString();
  uint256 fraction=meters%1000;
  if(fraction==0)return whole;
  bytes memory decimal=bytes((fraction+1000).toString());
  uint256 end=4;
  while(decimal[end-1]==bytes1("0"))end--;
  bytes memory tail=new bytes(end-1);
  for(uint256 i=1;i<end;i++)tail[i-1]=decimal[i];
  return string.concat(whole,".",string(tail));
 }
 function image(uint32 meters) public pure returns(string memory){
  return string.concat(__ART_PREFIX__,distanceLabel(meters),__ART_SUFFIX__);
 }
 function tokenURI(uint256 tokenId) public view override returns(string memory){
  _requireOwned(tokenId);
  Milestone memory m=milestones[tokenId];
  string memory data=string.concat('{"name":"Private Run #',tokenId.toString(),' / ',distanceLabel(m.thresholdMeters),' km","description":"A zero-knowledge proof verifies that a private numeric distance reaches the displayed goal, bound to its minting wallet and chain. Permanently bound to that wallet. No GPS data is stored. This NFT does not authenticate Garmin data or a real run.","image":"data:image/svg+xml;base64,',Base64.encode(bytes(image(m.thresholdMeters))),'","attributes":[{"trait_type":"Distance goal (meters)","value":',uint256(m.thresholdMeters).toString(),'},{"trait_type":"Attestation","value":"ZK distance verified"},{"trait_type":"GPS disclosure","value":"None"},{"trait_type":"Transferability","value":"Soulbound"}],"public_certificate_sha256":"',Strings.toHexString(uint256(m.publicDigest),32),'","distance_commitment":"',m.commitment.toString(),'"}');
  return string.concat("data:application/json;base64,",Base64.encode(bytes(data)));
 }
}
