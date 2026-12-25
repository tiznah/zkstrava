export const NETWORKS=Object.freeze({
 testnet:Object.freeze({key:'testnet',chainId:'0xb626',chainName:'Robinhood Chain Testnet',nativeCurrency:{name:'Ether',symbol:'ETH',decimals:18},rpcUrls:['https://rpc.testnet.chain.robinhood.com'],blockExplorerUrls:['https://explorer.testnet.chain.robinhood.com']}),
 mainnet:Object.freeze({key:'mainnet',chainId:'0x1237',chainName:'Robinhood Chain',nativeCurrency:{name:'Ether',symbol:'ETH',decimals:18},rpcUrls:['https://rpc.mainnet.chain.robinhood.com'],blockExplorerUrls:['https://robinhoodchain.blockscout.com']})
});
export function networkConfig(key){if(!Object.hasOwn(NETWORKS,key))throw new Error('Choose Robinhood mainnet or testnet.');return NETWORKS[key];}
export function explorerTransaction(key,hash){if(!/^0x[0-9a-fA-F]{64}$/.test(hash))throw new Error('Invalid transaction.');return networkConfig(key).blockExplorerUrls[0]+'/tx/'+hash;}
